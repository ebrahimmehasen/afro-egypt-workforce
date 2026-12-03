/** Name / number search used by the employee picker. Pure, so it is tested without a browser. */
export type PickerEmployee = { id: string; name: string; employeeNumber: string };

const ARABIC_MARKS = /[\u064B-\u065F\u0670\u0640]/g;

/** Lower-case, drop Arabic diacritics and tatweel, fold alef / ya / ta-marbuta variants, collapse spaces. */
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFKC")
    .replace(ARABIC_MARKS, "")
    .replace(/[\u0623\u0625\u0622]/g, "\u0627")
    .replace(/\u0649/g, "\u064A")
    .replace(/\u0629/g, "\u0647")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Every word typed must appear in the name or the employee number. An empty query returns everyone. */
export function filterEmployees<T extends PickerEmployee>(employees: T[], query: string): T[] {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return employees;
  return employees.filter((e) => {
    const hay = `${normalizeSearch(e.name)} ${normalizeSearch(e.employeeNumber)}`;
    return words.every((w) => hay.includes(w));
  });
}

export function employeeLabel(e: PickerEmployee): string {
  return `${e.name} — ${e.employeeNumber}`;
}
