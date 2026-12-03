import { describe, expect, it } from "vitest";
import { filterEmployees, normalizeSearch } from "@/lib/employee-search";

const list = [
  { id: "1", name: "أحمد محمد", employeeNumber: "WH-001" },
  { id: "2", name: "احمد علي حسن", employeeNumber: "WH-002" },
  { id: "3", name: "منى إبراهيم", employeeNumber: "SEC-010" },
];

describe("employee picker search", () => {
  it("returns everyone for an empty query", () => expect(filterEmployees(list, "  ")).toHaveLength(3));
  it("folds alef variants", () => expect(filterEmployees(list, "احمد").map((e) => e.id)).toEqual(["1", "2"]));
  it("matches by employee number", () => expect(filterEmployees(list, "sec-01").map((e) => e.id)).toEqual(["3"]));
  it("needs every typed word, in any order", () => expect(filterEmployees(list, "علي احمد").map((e) => e.id)).toEqual(["2"]));
  it("ignores diacritics and extra spaces", () => expect(normalizeSearch("  أَحْمَد   ")).toBe("احمد"));
  it("returns nothing when no match", () => expect(filterEmployees(list, "zzz")).toEqual([]));
});
