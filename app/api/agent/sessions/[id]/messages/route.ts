import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createBrain } from "@/lib/agent/brain";
import { AGENT_MEMBERSHIP_REQUIRED, requireAgentMembership } from "@/lib/agent/membership-gate";
import { runAgentTurn } from "@/lib/agent/loop";
import { listCanvasItems, listCanvasItemsWithError, type ToolContext } from "@/lib/agent/tools";
import { ensureUserProfile } from "@/lib/auth/ensure-profile";
import { getCreditBalance } from "@/lib/auth/balance";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AgentProgressEvent, BrainTurnMessage, CanvasItem } from "@/lib/agent/types";

export const maxDuration = 300;

const messageRequestSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  selectedGenerationId: z.string().uuid().nullable().default(null),
});

const HISTORY_WINDOW = 12;

type MessagesRouteContext = { params: Promise<{ id: string }> };

async function removeOrphanUserMessage(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  userMessageId: string,
): Promise<boolean> {
  try {
    const result = await admin.from("agent_messages").delete().eq("id", userMessageId);
    if (!result || result.error !== null) {
      console.error(result?.error ?? new Error("delete_orphan_message_unknown_error"));
      return false;
    }
    return true;
  } catch (cleanupError) {
    console.error(cleanupError);
    return false;
  }
}

async function cleanupUserMessageIfNoNewArtwork(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  sessionId: string,
  userMessageId: string,
  beforeGenerationIds: ReadonlySet<string> | null,
): Promise<boolean> {
  if (beforeGenerationIds === null) {
    return false;
  }

  try {
    const afterCanvas = await listCanvasItemsWithError(admin, sessionId);
    if (afterCanvas.error !== null || afterCanvas.data === null) {
      console.error(afterCanvas.error ?? new Error("canvas_query_missing_data"));
      return false;
    }

    const hasNewArtwork =
      afterCanvas.data.length > beforeGenerationIds.size ||
      afterCanvas.data.some((item) => !beforeGenerationIds.has(item.generationId));
    if (hasNewArtwork) {
      return false;
    }
  } catch (canvasError) {
    console.error(canvasError);
    return false;
  }

  return removeOrphanUserMessage(admin, userMessageId);
}

export async function POST(request: Request, context: MessagesRouteContext) {
  const { id } = await context.params;
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const parsed = messageRequestSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request", issues: parsed.error.flatten() }, { status: 400 });
  }

  // RLS: another user's session id is indistinguishable from a missing one.
  const { data: session } = await supabase.from("agent_sessions").select("id, title").eq("id", id).maybeSingle();

  if (!session) {
    return NextResponse.json({ error: "session_not_found" }, { status: 404 });
  }

  try {
    await ensureUserProfile(user);
  } catch {
    return NextResponse.json({ error: "profile_unavailable" }, { status: 500 });
  }

  const admin = createSupabaseAdminClient();

  // Agent mode is members-only; enforce before any message or tool work.
  // Gate placement follows the ownership 404 above so probing foreign
  // sessions still reports "not found" regardless of membership.
  const gate = await requireAgentMembership(admin, user.id);

  if (!gate.allowed) {
    return NextResponse.json({ error: AGENT_MEMBERSHIP_REQUIRED }, { status: 403 });
  }

  const wantsStream = request.headers.get("x-agent-stream") === "1" ||
    request.headers.get("accept")?.split(",").some((value) => value.split(";")[0].trim().toLowerCase() === "text/event-stream");
  const run = (onProgress?: (event: AgentProgressEvent) => void) =>
    completeTurn({ admin, id, userId: user.id, message: parsed.data, totalCredits: gate.balance.totalCredits, onProgress });

  if (wantsStream) return streamTurn(run);

  const { body, status } = await run();
  return NextResponse.json(body, { status });
}

async function completeTurn({ admin, id, userId, message, totalCredits, onProgress }: {
  admin: ReturnType<typeof createSupabaseAdminClient>;
  id: string;
  userId: string;
  message: z.infer<typeof messageRequestSchema>;
  totalCredits: number;
  onProgress?: (event: AgentProgressEvent) => void;
}) {
  const userMessageId = randomUUID();
  const { error: insertUserError } = await admin.from("agent_messages").insert({
    id: userMessageId,
    session_id: id,
    role: "user",
    content: message.text,
  });

  if (insertUserError) {
    console.error(insertUserError);
    return { body: { error: "message_store_failed", userMessageRemoved: true }, status: 500 };
  }

  const { data: historyRows } = await admin
    .from("agent_messages")
    .select("role, content")
    .eq("session_id", id)
    .neq("id", userMessageId)
    .order("created_at", { ascending: false })
    .limit(HISTORY_WINDOW);

  const history: BrainTurnMessage[] = (historyRows ?? [])
    .slice()
    .reverse()
    .map((row) => ({ role: row.role === "user" ? "user" : "assistant", content: row.content }));

  let canvas: CanvasItem[] = [];
  let beforeGenerationIds: Set<string> | null = null;

  try {
    const beforeCanvas = await listCanvasItemsWithError(admin, id);
    if (beforeCanvas.error !== null || beforeCanvas.data === null) {
      console.error(beforeCanvas.error ?? new Error("canvas_query_missing_data"));
    } else {
      canvas = beforeCanvas.data;
      beforeGenerationIds = new Set(beforeCanvas.data.map((item) => item.generationId));
    }
  } catch (canvasError) {
    console.error(canvasError);
  }

  let brain;

  try {
    brain = createBrain();
  } catch (error) {
    console.error(error);
    const userMessageRemoved = await removeOrphanUserMessage(admin, userMessageId);
    return { body: { error: "agent_provider_unavailable", userMessageRemoved }, status: 500 };
  }

  const ctx: ToolContext = {
    userId,
    sessionId: id,
    admin,
    // Evaluated once by the membership gate; the generation RPC stays the
    // authoritative per-image balance enforcement.
    totalCredits,
    lastBuiltPrompt: null,
  };

  let turn: Awaited<ReturnType<typeof runAgentTurn>>;

  try {
    turn = await runAgentTurn({
      brain,
      userText: message.text,
      history,
      context: { canvas, selectedGenerationId: message.selectedGenerationId },
      ctx,
      onProgress,
    });
  } catch (error) {
    console.error(error);
    const userMessageRemoved = await cleanupUserMessageIfNoNewArtwork(admin, id, userMessageId, beforeGenerationIds);
    return { body: { error: "agent_turn_failed", userMessageRemoved }, status: 502 };
  }

  const { data: assistantMessage, error: insertAssistantError } = await admin
    .from("agent_messages")
    .insert({
      session_id: id,
      role: "assistant",
      content: turn.replyText,
      trace: turn.trace,
    })
    .select("id, role, content, trace, created_at")
    .single();

  if (insertAssistantError || !assistantMessage) {
    console.error(insertAssistantError);
    const userMessageRemoved = await cleanupUserMessageIfNoNewArtwork(admin, id, userMessageId, beforeGenerationIds);
    return { body: { error: "message_store_failed", userMessageRemoved }, status: 500 };
  }

  const isFirstExchange = history.length === 0;
  const { error: sessionError } = await admin
    .from("agent_sessions")
    .update({
      last_message_at: new Date().toISOString(),
      ...(isFirstExchange ? { title: message.text.slice(0, 30) } : {}),
    })
    .eq("id", id);

  if (sessionError) {
    console.error(sessionError);
  }

  const nextCanvas = await listCanvasItems(admin, id);
  // Kept numeric (dual-pool total) to preserve the workbench contract.
  let remainingCredits: number | null = null;

  try {
    remainingCredits = (await getCreditBalance(admin, userId)).totalCredits;
  } catch {
    remainingCredits = null;
  }

  return {
    status: 200,
    body: {
      userMessage: { id: userMessageId, role: "user", content: message.text, trace: [], created_at: new Date().toISOString() },
      assistantMessage,
      canvas: nextCanvas,
      remainingCredits,
    },
  };
}

function streamTurn(run: (onProgress: (event: AgentProgressEvent) => void) => ReturnType<typeof completeTurn>) {
  const encoder = new TextEncoder();
  let canceled = false;
  let heartbeat: ReturnType<typeof setInterval>;
  function stopStreaming() {
    canceled = true;
    clearInterval(heartbeat);
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (frame: string) => {
        if (canceled) return;
        try {
          controller.enqueue(encoder.encode(frame));
        } catch {
          stopStreaming();
        }
      };
      const emit = (event: "progress" | "result" | "error", data: unknown) => {
        write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      heartbeat = setInterval(() => write(": ping\n\n"), 10_000);
      write(": connected\n\n");
      void run((event) => emit("progress", event))
        .then(({ body, status }) => emit(status === 200 ? "result" : "error", body))
        .catch((error: unknown) => {
          console.error(error);
          emit("error", { error: "agent_turn_failed", userMessageRemoved: false });
        })
        .finally(() => {
          clearInterval(heartbeat);
          if (canceled) return;
          try {
            controller.close();
          } catch {
            // A disconnect can close the controller before this callback runs.
            stopStreaming();
          }
        });
    },
    cancel() {
      // Keep the turn's persistence and cleanup running after a client disconnect.
      stopStreaming();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
