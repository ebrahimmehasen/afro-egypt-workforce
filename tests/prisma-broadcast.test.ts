import { describe, expect, it, vi } from "vitest";

vi.mock("@prisma/client", () => ({ PrismaClient: class { $extends() { return {}; } } }));

const { broadcastsChange } = await import("@/lib/prisma");

describe("which writes make every open page refresh", () => {
  it("a write to real data does", () => {
    expect(broadcastsChange("AttendanceLog", "create")).toBe(true);
    expect(broadcastsChange("Leave", "updateMany")).toBe(true);
  });
  it("a read never does", () => expect(broadcastsChange("Employee", "findMany")).toBe(false));
  it("the bell's own bookkeeping never does — it would loop: refresh, re-read the bell, write, refresh…", () => {
    expect(broadcastsChange("UserNotification", "createMany")).toBe(false);
    expect(broadcastsChange("UserNotification", "updateMany")).toBe(false);
  });
});
