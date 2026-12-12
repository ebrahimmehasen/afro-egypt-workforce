import {
  EMPLOYEE_DOCUMENT_TYPES,
  CORE_REQUIRED_EMPLOYEE_DOCUMENT_TYPES,
  EmployeeDocument,
  EmployeeDocumentType,
  Gender,
} from "@/lib/types";
import type { Dictionary } from "@/lib/i18n/dictionary";

// Client-safe (imported by documents-panel.tsx / acknowledgments-panel.tsx) —
// no Node built-ins here. Server-only storage paths live in
// @/lib/document-storage instead.

/** "Other" is a catch-all shelf, not a document anyone can be missing. */
export function canBeRequired(type: EmployeeDocumentType): boolean {
  return type !== "other";
}

type DocEmployee = { gender?: Gender; isDriver?: boolean; jobTitle?: string };

/** A job title that says the person drives (سائق / سواق / driver). */
export function looksLikeDriver(jobTitle: string | null | undefined): boolean {
  return /سائق|سواق|driver/i.test(jobTitle ?? "");
}

/**
 * Whether the driving licence is part of this employee's required papers: the "driver" switch on the employee, OR a job
 * title that says driver — so the paper cannot be skipped just because nobody remembered to switch it on.
 */
export function isDriverEmployee(employee: DocEmployee): boolean {
  return Boolean(employee.isDriver) || looksLikeDriver(employee.jobTitle);
}

/**
 * "المستوى الأول" for THIS employee: the core checklist, plus the military certificate for a
 * man and a driving licence for a driver — never for a woman, or for anyone who isn't a driver.
 * The company-wide default with no employee context (used when nothing else is known).
 */
export function defaultRequiredDocumentTypes(employee: DocEmployee): EmployeeDocumentType[] {
  return [
    ...CORE_REQUIRED_EMPLOYEE_DOCUMENT_TYPES,
    ...(employee.gender === "male" ? (["military_certificate"] as const) : []),
    ...(isDriverEmployee(employee) ? (["driving_license"] as const) : []),
  ];
}

/** Reads the stored JSON, keeping only known, requirable types. `undefined` = the company default. */
export function parseRequiredDocuments(raw: unknown): EmployeeDocumentType[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return EMPLOYEE_DOCUMENT_TYPES.filter((t) => canBeRequired(t) && raw.includes(t));
}

/** Display order of required papers, most important first. Types not listed go last, in their usual order. */
export const DOCUMENT_IMPORTANCE_ORDER: EmployeeDocumentType[] = [
  "national_id_photo",
  "personal_photo",
  "cv",
  "birth_certificate",
  "qualification_certificate",
  "military_certificate",
  "criminal_record",
  "work_experience_certificate",
  "health_certificate",
  "social_insurance_form",
  "work_contract",
  "job_application_form",
  "company_policy",
  "driving_license",
];

export function sortByImportance(types: EmployeeDocumentType[]): EmployeeDocumentType[] {
  const rank = (t: EmployeeDocumentType) => {
    const i = DOCUMENT_IMPORTANCE_ORDER.indexOf(t);
    return i === -1 ? DOCUMENT_IMPORTANCE_ORDER.length : i;
  };
  return [...types].sort((a, b) => rank(a) - rank(b));
}

/** Slots that do not apply to this employee at all (military service for a woman). Display only; nothing stored changes. */
export function inapplicableDocumentTypes(employee: DocEmployee): EmployeeDocumentType[] {
  return employee.gender === "female" ? ["military_certificate"] : [];
}

/**
 * The optional (not required) slots the documents panel lists. A slot that does not apply to this employee is hidden only
 * while it is empty: a file that already exists is always shown, so it can still be seen, downloaded or deleted.
 */
export function optionalSlotTypes(
  allTypes: readonly EmployeeDocumentType[],
  requiredTypes: readonly EmployeeDocumentType[],
  hiddenTypes: readonly EmployeeDocumentType[],
  typesWithFile: ReadonlySet<EmployeeDocumentType>,
  canManage: boolean,
): EmployeeDocumentType[] {
  return allTypes.filter(
    (ty) => !requiredTypes.includes(ty) && (typesWithFile.has(ty) || (canManage && !hiddenTypes.includes(ty))),
  );
}

/**
 * The document types this employee must have on file, most important first: the basic papers everyone owes (their computed
 * default), plus anything extra on their own list. A basic paper cannot be taken off one person's list, and the driving
 * licence is required of drivers only: for anyone else it stays among the optional papers (owner, 12 Dec).
 */
export function requiredDocumentTypes(employee: DocEmployee & { requiredDocuments?: EmployeeDocumentType[] }): EmployeeDocumentType[] {
  const hidden = inapplicableDocumentTypes(employee);
  return sortByImportance(
    [...new Set([...defaultRequiredDocumentTypes(employee), ...(employee.requiredDocuments ?? [])])].filter(
      (t) => !hidden.includes(t) && (t !== "driving_license" || isDriverEmployee(employee)),
    ),
  );
}

/**
 * The required list after moving `type` in or out of it, against `defaults` (this employee's own
 * computed default — see `defaultRequiredDocumentTypes`). Returns `null` when the result is that
 * default again, so an employee only carries a custom list while they actually differ from it.
 */
export function withRequirement(
  current: EmployeeDocumentType[],
  type: EmployeeDocumentType,
  required: boolean,
  defaults: EmployeeDocumentType[] = CORE_REQUIRED_EMPLOYEE_DOCUMENT_TYPES,
): EmployeeDocumentType[] | null {
  const set = new Set(current);
  if (required) set.add(type);
  else set.delete(type);
  const isDefault = set.size === defaults.length && defaults.every((t) => set.has(t));
  return isDefault ? null : EMPLOYEE_DOCUMENT_TYPES.filter((t) => set.has(t));
}

/** Required document types nothing is filed under yet — against `required`, else the company default. */
export function missingDocumentTypes(
  docs: EmployeeDocument[],
  required: EmployeeDocumentType[] = CORE_REQUIRED_EMPLOYEE_DOCUMENT_TYPES,
): EmployeeDocumentType[] {
  const present = new Set(docs.map((d) => d.type));
  return required.filter((t) => !present.has(t));
}

export function documentsComplete(
  docs: EmployeeDocument[],
  required: EmployeeDocumentType[] = CORE_REQUIRED_EMPLOYEE_DOCUMENT_TYPES,
): boolean {
  return missingDocumentTypes(docs, required).length === 0;
}

export function documentTypeLabel(type: EmployeeDocumentType, t: Dictionary): string {
  return t.documents.types[type];
}

/** Accepted upload MIME types + the max size (bytes). Shared by the client input and the API route. */
export const ACCEPTED_DOCUMENT_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024; // 8 MB
