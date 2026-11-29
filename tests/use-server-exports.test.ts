import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Next refuses, in a production build, a "use server" file that exports anything but async functions (types are fine, they
// are erased): the page that imports it answers "Application error". This catches it before a deploy does.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

describe("use server files", () => {
  it("export only async functions (and types)", () => {
    const bad: string[] = [];
    for (const f of files("src")) {
      const text = readFileSync(f, "utf8");
      if (!/^\s*["']use server["']/.test(text)) continue;
      for (const line of text.split(/\r?\n/)) {
        if (/^export (const|let|var|class|enum|default)\b/.test(line) || /^export \{/.test(line)) bad.push(`${f}: ${line.trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
