/**
 * The fixed, code-defined list of employee fields an admin may add to a "basic only" department head's account
 * (see HeadAccessSettings.basicFields). name and employee number are never on this list — they identify the row
 * and are always shown, basic or full. Salary, allowances, national id, address and documents are never on it
 * either: there is no admin UI to add them, so they can never show for a "basic" head.
 */
export const HEAD_BASIC_FIELD_KEYS = ["department", "jobTitle", "phone", "hireDate", "status"] as const;
export type HeadBasicFieldKey = (typeof HEAD_BASIC_FIELD_KEYS)[number];
