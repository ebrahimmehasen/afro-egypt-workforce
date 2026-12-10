// Smart Documents, the pure part: which {{placeholders}} a template may use, and how a template becomes the text of one
// employee's paper. No I/O, no clock of its own. Pay data is deliberately NOT a placeholder: a printed paper is handed
// around, and salary has its own gated screens.

export interface DocumentValues {
  employee_name: string;
  employee_number: string;
  national_id: string;
  job_title: string;
  department: string;
  hire_date: string;
  phone: string;
  address: string;
  qualification: string;
  today: string;
  company_name: string;
  company_address: string;
  company_phone: string;
}
export type PlaceholderKey = keyof DocumentValues;

export const PLACEHOLDERS: { key: PlaceholderKey; ar: string; en: string }[] = [
  { key: "employee_name", ar: "اسم الموظف", en: "Employee name" },
  { key: "employee_number", ar: "كود الموظف", en: "Employee number" },
  { key: "national_id", ar: "الرقم القومي", en: "National ID" },
  { key: "job_title", ar: "الوظيفة", en: "Job title" },
  { key: "department", ar: "القسم", en: "Department" },
  { key: "hire_date", ar: "تاريخ التعيين", en: "Hire date" },
  { key: "phone", ar: "رقم الموبايل", en: "Phone" },
  { key: "address", ar: "العنوان", en: "Address" },
  { key: "qualification", ar: "المؤهل", en: "Qualification" },
  { key: "today", ar: "تاريخ اليوم", en: "Today's date" },
  { key: "company_name", ar: "اسم الشركة", en: "Company name" },
  { key: "company_address", ar: "عنوان الشركة", en: "Company address" },
  { key: "company_phone", ar: "تليفون الشركة", en: "Company phone" },
];
const KEYS = new Set<string>(PLACEHOLDERS.map((p) => p.key));

// Safety guards, not product limits. The title is a VARCHAR(191) column; the text is LONGTEXT, and the cap keeps one save
// well under the 1 MB server-action request body (200,000 characters is at most ~800 KB even if every one takes 4 bytes).
// Nothing limits how many templates exist or how many papers are generated.
export const MAX_TITLE = 191;
export const MAX_BODY = 200_000;
const TOKEN = /\{\{\s*([a-z_]+)\s*\}\}/g;

/** The placeholder names a body uses, in order, without repeats (known or not). */
export function placeholdersIn(body: string): string[] {
  const seen: string[] = [];
  for (const m of body.matchAll(TOKEN)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

/** Names used in the body that are not placeholders the system knows, so a typo is caught when the template is saved. */
export const unknownPlaceholders = (body: string) => placeholdersIn(body).filter((k) => !KEYS.has(k));

/**
 * Fills a template. A known placeholder with no data becomes a blank line to write on ("........"), never "undefined" or the
 * raw token. An unknown one is left as typed so the printed paper makes the mistake obvious.
 */
export function renderTemplate(body: string, values: Partial<Record<string, string>>): string {
  return body.replace(TOKEN, (whole, key: string) => {
    if (!KEYS.has(key)) return whole;
    const v = (values[key] ?? "").trim();
    return v === "" ? "........" : v;
  });
}

/** Starter papers HR can add with one click, then edit freely. Wording only; every one is an ordinary template afterwards. */
export const STARTER_TEMPLATES: { title: string; body: string }[] = [
  {
    title: "إقرار استلام عمل / Work start declaration",
    body: "{{company_name}}\n\nإقرار استلام عمل\n\nأقر أنا / {{employee_name}} ، رقم قومي {{national_id}} ، بأنني استلمت العمل بوظيفة {{job_title}} بقسم {{department}} بتاريخ {{hire_date}} ، وأتعهد بالالتزام بلوائح الشركة.\n\nالتاريخ: {{today}}\n\nتوقيع الموظف: ....................",
  },
  {
    title: "بيان بيانات موظف / Employee data sheet",
    body: "{{company_name}}\n\nبيان بيانات موظف\n\nالاسم: {{employee_name}}\nكود الموظف: {{employee_number}}\nالرقم القومي: {{national_id}}\nالوظيفة: {{job_title}}\nالقسم: {{department}}\nتاريخ التعيين: {{hire_date}}\nالموبايل: {{phone}}\nالعنوان: {{address}}\nالمؤهل: {{qualification}}\n\nتحريراً في {{today}}\n\nتوقيع الموظف: ....................        اعتماد الإدارة: ....................",
  },
];
