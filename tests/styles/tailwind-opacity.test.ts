import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCAN_DIRS = ["app", "components"];

const VALID_TAILWIND_V3_OPACITIES = new Set([
  "0",
  "5",
  "10",
  "15",
  "20",
  "25",
  "30",
  "35",
  "40",
  "45",
  "50",
  "55",
  "60",
  "65",
  "70",
  "75",
  "80",
  "85",
  "90",
  "95",
  "100",
]);

const UTILITY_OPACITY_RE =
  /(?:^|[\s"'`:])((?:bg|text|border|ring|divide|from|via|to|fill|stroke|shadow|placeholder|outline|decoration|accent|caret)-[^\s"'`/]+)\/(\d+)(?=$|[\s"'`])/g;

const TEXT_SIZE_LEADING_RE = /^text-(?:xs|sm|base|lg|xl|[2-9]xl|\[\d+(?:\.\d+)?(?:px|rem|em|vw|vh|%)\])$/;

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];

  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) {
      results.push(fullPath);
    }
  }

  return results;
}

describe("Tailwind v3 opacity modifiers", () => {
  it("uses only valid Tailwind v3 scale opacity steps (or bracketed arbitrary values) across app/ and components/", () => {
    const violations: string[] = [];

    for (const dirName of SCAN_DIRS) {
      const absDir = path.join(ROOT, dirName);
      for (const filePath of collectSourceFiles(absDir)) {
        const content = readFileSync(filePath, "utf8");
        const lines = content.split(/\r?\n/);

        lines.forEach((line, idx) => {
          UTILITY_OPACITY_RE.lastIndex = 0;
          let match: RegExpExecArray | null;

          while ((match = UTILITY_OPACITY_RE.exec(line)) !== null) {
            const utility = match[1];
            const opacity = match[2];

            if (TEXT_SIZE_LEADING_RE.test(utility)) {
              continue;
            }

            if (!VALID_TAILWIND_V3_OPACITIES.has(opacity)) {
              const rel = path.relative(ROOT, filePath).replaceAll("\\", "/");
              violations.push(`${rel}:${idx + 1} -> ${utility}/${opacity}`);
            }
          }
        });
      }
    }

    expect(violations).toEqual([]);
  });
});
