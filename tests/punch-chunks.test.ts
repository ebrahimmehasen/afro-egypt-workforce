import { describe, expect, it } from "vitest";
import { firstPunchDays, punchChunk, PUNCH_CHUNK_DAYS, PUNCH_FIRST_DAYS } from "@/lib/punch-chunks";

const days = (n: number) => Array.from({ length: n }, (_, i) => `d${i}`); // newest first

describe("punch history chunking", () => {
  it("first screen is the latest 3 days", () => {
    expect(PUNCH_FIRST_DAYS).toBe(3);
    expect(firstPunchDays(days(10))).toEqual(["d0", "d1", "d2"]);
    expect(firstPunchDays(days(2))).toEqual(["d0", "d1"]);
    expect(firstPunchDays([])).toEqual([]);
  });
  it("older chunks are 30 days and follow on exactly from what is shown", () => {
    expect(PUNCH_CHUNK_DAYS).toBe(30);
    const all = days(100);
    const a = punchChunk(all, 3);
    expect(a.slice).toHaveLength(30);
    expect(a.slice[0]).toBe("d3");
    expect(a.slice[29]).toBe("d32");
    expect(a.hasMore).toBe(true);
    const b = punchChunk(all, 33);
    expect(b.slice[0]).toBe("d33");
  });
  it("chunks plus the first screen cover every day once, no gaps or repeats", () => {
    const all = days(100);
    const seen = [...firstPunchDays(all)];
    let offset = seen.length;
    for (let i = 0; i < 10; i++) {
      const { slice, hasMore } = punchChunk(all, offset);
      seen.push(...slice);
      offset += slice.length;
      if (!hasMore) break;
    }
    expect(seen).toEqual(all);
  });
  it("hasMore is false when the last chunk ends exactly at the end, and true one day before", () => {
    expect(punchChunk(days(33), 3)).toMatchObject({ hasMore: false });
    expect(punchChunk(days(34), 3)).toMatchObject({ hasMore: true });
  });
  it("offset past the end gives an empty chunk and no more", () => {
    expect(punchChunk(days(5), 50)).toEqual({ slice: [], hasMore: false });
  });
  it("a bad offset counts as 0", () => {
    for (const bad of [-5, NaN, Infinity, 1.9 - 2, "abc" as unknown as number]) {
      expect(punchChunk(days(40), bad).slice[0]).toBe("d0");
    }
    expect(punchChunk(days(40), 2.7).slice[0]).toBe("d2");
  });
});
