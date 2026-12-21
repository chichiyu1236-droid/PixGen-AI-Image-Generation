import type { AgentProgressEvent } from "@/lib/agent/types";

export async function readAgentStream<T>(response: Response, onProgress: (event: AgentProgressEvent) => void): Promise<T> {
  if (!response.body) throw new Error("Missing Agent stream body");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      if (!done) buffer = frames.pop() ?? "";

      for (const frame of frames) {
        const lines = frame.split(/\r?\n/);
        const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
        const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).replace(/^ /, "")).join("\n");
        if (!data) continue;
        if (event === "result" || event === "error") return JSON.parse(data) as T;
        if (event === "progress") onProgress(JSON.parse(data) as AgentProgressEvent);
      }
      if (done) throw new Error("Agent stream ended before the result");
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
