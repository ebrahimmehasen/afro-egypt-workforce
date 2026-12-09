import { describe, expect, it } from "vitest";
import { contains, executeTool, getEmployee, norm, searchEmployees, type ToolContext } from "@/lib/assistant/employee-tools";
import type { Employee } from "@/lib/types";
import { ctx as base } from "./helpers/assistant-fixture";

// A newly added employee must be reachable exactly like an old one: by code, by the exact name, and by the other
// common spelling of the name, with spaces left over from data entry ignored. Fictional people only.
const person = (n: number, over: Partial<Employee> = {}): Employee => ({
  ...base.db.employees[0],
  id: `new-id-${n}`,
  employeeNumber: `NEW-${String(n).padStart(3, "0")}`,
  name: `موظف ${n}`,
  hireDate: "2026-12-01",
  ...over,
});

const newcomers = [
  person(1, { name: "محمود علي ", employeeNumber: "NEW-001" }), // trailing space left by data entry
  person(2, { name: "إسراء  عرفة", employeeNumber: "NEW-002" }), // hamza, ta marbuta, double space
  person(3, { name: "أحمد  صبري", employeeNumber: "NEW-003" }),
];
const withNew: ToolContext = { ...base, db: { ...base.db, employees: [...base.db.employees, ...newcomers] } };

describe("name matching folds Arabic spelling variants", () => {
  it("treats alef forms, ta marbuta, alef maqsura, diacritics and spaces as the same", () => {
    expect(norm("أحمد")).toBe(norm("احمد"));
    expect(norm("عرفة")).toBe(norm("عرفه"));
    expect(norm("علي")).toBe(norm("على"));
    expect(norm("مُحَمَّد")).toBe(norm("محمد"));
    expect(norm("  محمود   علي ")).toBe("محمود علي");
    expect(norm("PROD-001")).toBe("prod-001");
    expect(contains("إسراء عرفة", norm("اسراء عرفه"))).toBe(true);
    expect(contains(undefined, norm("x"))).toBe(false);
  });
});

describe("a newly created employee is found", () => {
  it("by employee number (any case)", () => {
    expect(getEmployee(withNew, { query: "new-001" })).toMatchObject({ identity: { employeeNumber: "NEW-001", name: "محمود علي " } });
    expect(searchEmployees(withNew, { query: "NEW-003" })).toMatchObject({ total: 1 });
  });

  it("by the exact name", () => {
    expect(getEmployee(withNew, { query: "محمود علي" })).toMatchObject({ identity: { employeeNumber: "NEW-001" } });
    expect(searchEmployees(withNew, { query: "محمود علي" }).employees.map((e) => e.name.trim())).toEqual(["محمود علي"]);
  });

  it("by the other spelling of the name", () => {
    expect(getEmployee(withNew, { query: "محمود على" })).toMatchObject({ identity: { employeeNumber: "NEW-001" } }); // ي / ى
    expect(getEmployee(withNew, { query: "اسراء عرفه" })).toMatchObject({ identity: { employeeNumber: "NEW-002" } }); // إ / ا, ة / ه, spaces
    expect(searchEmployees(withNew, { query: "احمد صبري" }).total).toBe(1); // أ / ا
  });

  it("still says nobody matches for an unknown name", () => {
    expect(getEmployee(withNew, { query: "اسم مش موجود" })).toMatchObject({ found: false });
  });
});

describe("search_employees pages through a long list", () => {
  const many: ToolContext = { ...base, db: { ...base.db, employees: Array.from({ length: 50 }, (_, i) => person(i + 10)) } };

  it("reports that more are available, and where the next page starts", () => {
    const first = searchEmployees(many, { limit: 40 });
    expect(first).toMatchObject({ total: 50, offset: 0, showing: 40, moreAvailable: true, nextOffset: 40 });
    expect(first.employees).toHaveLength(40);
  });

  it("returns the rest with an offset, and no hint on the last page", () => {
    const second = searchEmployees(many, { limit: 40, offset: 40 });
    expect(second).toMatchObject({ total: 50, offset: 40, showing: 10 });
    expect(second).not.toHaveProperty("moreAvailable");
    expect(second.employees.map((e) => e.name)).toEqual(Array.from({ length: 10 }, (_, i) => `موظف ${i + 50}`));
    expect(searchEmployees(many, { offset: 500 })).toMatchObject({ showing: 0, employees: [] });
  });

  it("takes offset through the tool entry point and ignores bad values", () => {
    const viaTool = executeTool("search_employees", { limit: 5, offset: 5 }, many) as { employees: { name: string }[]; offset: number };
    expect(viaTool.offset).toBe(5);
    expect(viaTool.employees[0].name).toBe("موظف 15");
    expect(searchEmployees(many, { offset: -3 })).toMatchObject({ offset: 0 });
  });

  it("makes a short list unchanged: no hint when everything fits", () => {
    expect(searchEmployees(base, {})).not.toHaveProperty("moreAvailable");
  });
});
