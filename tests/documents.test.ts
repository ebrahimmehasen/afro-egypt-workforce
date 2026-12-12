import { describe, expect, it } from "vitest";
import {
  canBeRequired,
  defaultRequiredDocumentTypes,
  documentsComplete,
  missingDocumentTypes,
  parseRequiredDocuments,
  requiredDocumentTypes,
  withRequirement,
} from "@/lib/documents";
import {
  CORE_REQUIRED_EMPLOYEE_DOCUMENT_TYPES,
  OPTIONAL_EMPLOYEE_DOCUMENT_TYPES,
  REQUIRED_EMPLOYEE_DOCUMENT_TYPES,
  EmployeeDocument,
} from "@/lib/types";

const doc = (type: EmployeeDocument["type"]): EmployeeDocument => ({
  id: `d-${type}`,
  employeeId: "EMP-1",
  type,
  fileUrl: `/uploads/employees/EMP-1/documents/${type}-1.jpg`,
  uploadedAt: "2026-09-06T10:00:00.000Z",
});

describe("missingDocumentTypes", () => {
  it("lists every required type when nothing is uploaded", () => {
    expect(missingDocumentTypes([])).toEqual(REQUIRED_EMPLOYEE_DOCUMENT_TYPES);
    expect(documentsComplete([])).toBe(false);
  });

  it("returns only the required types still missing", () => {
    const have = [doc("national_id_photo"), doc("birth_certificate")];
    const missing = missingDocumentTypes(have);
    expect(missing).not.toContain("national_id_photo");
    expect(missing).not.toContain("birth_certificate");
    expect(missing).toHaveLength(REQUIRED_EMPLOYEE_DOCUMENT_TYPES.length - 2);
  });

  it("is complete once every required type is present", () => {
    const all = REQUIRED_EMPLOYEE_DOCUMENT_TYPES.map(doc);
    expect(missingDocumentTypes(all)).toEqual([]);
    expect(documentsComplete(all)).toBe(true);
  });

  it("never demands an optional type", () => {
    const missing = missingDocumentTypes([]);
    for (const optional of OPTIONAL_EMPLOYEE_DOCUMENT_TYPES) {
      expect(missing).not.toContain(optional);
    }
    // uploading optional extras alone still leaves the file incomplete
    expect(documentsComplete(OPTIONAL_EMPLOYEE_DOCUMENT_TYPES.map(doc))).toBe(false);
  });

  it("ignores duplicate types", () => {
    expect(missingDocumentTypes([doc("national_id_photo"), doc("national_id_photo")])).toHaveLength(
      REQUIRED_EMPLOYEE_DOCUMENT_TYPES.length - 1,
    );
  });
});

describe("per-employee required documents", () => {
  it("falls back to the company default until a custom list is set", () => {
    expect(requiredDocumentTypes({}).slice().sort()).toEqual([...REQUIRED_EMPLOYEE_DOCUMENT_TYPES].sort());
    // a list of one's own only adds to the basic papers
    expect(requiredDocumentTypes({ requiredDocuments: ["experience_certificate"] })).toEqual(expect.arrayContaining([...REQUIRED_EMPLOYEE_DOCUMENT_TYPES, "experience_certificate"]));
  });

  it("measures what's missing against the employee's own list", () => {
    const required = ["national_id_photo", "driving_license"] as const;
    expect(missingDocumentTypes([doc("national_id_photo")], [...required])).toEqual(["driving_license"]);
    expect(documentsComplete([doc("national_id_photo"), doc("driving_license")], [...required])).toBe(true);
  });

  it("moves a type into the required list", () => {
    const next = withRequirement(REQUIRED_EMPLOYEE_DOCUMENT_TYPES, "driving_license", true);
    expect(next).toContain("driving_license");
    expect(next).toHaveLength(REQUIRED_EMPLOYEE_DOCUMENT_TYPES.length + 1);
  });

  it("moves a type out of the required list", () => {
    const next = withRequirement(REQUIRED_EMPLOYEE_DOCUMENT_TYPES, "personal_photo", false);
    expect(next).not.toContain("personal_photo");
    expect(next).toHaveLength(REQUIRED_EMPLOYEE_DOCUMENT_TYPES.length - 1);
  });

  it("returns null once the list is back to the company default", () => {
    const custom = withRequirement(REQUIRED_EMPLOYEE_DOCUMENT_TYPES, "driving_license", true)!;
    expect(withRequirement(custom, "driving_license", false)).toBeNull();
  });

  it("keeps the canonical order regardless of the order things were toggled in", () => {
    const a = withRequirement(withRequirement([], "cv", true)!, "national_id_photo", true);
    expect(a).toEqual(["cv", "national_id_photo"]);
  });

  it("parses stored JSON defensively", () => {
    expect(parseRequiredDocuments(null)).toBeUndefined();
    expect(parseRequiredDocuments("nope")).toBeUndefined();
    expect(parseRequiredDocuments(["cv", "made_up", "other", "national_id_photo"])).toEqual(["cv", "national_id_photo"]);
  });

  it("never treats 'other' as requirable", () => {
    expect(canBeRequired("other")).toBe(false);
    expect(canBeRequired("cv")).toBe(true);
  });
});

describe("gender/driver-conditional defaults", () => {
  it("asks for the military certificate only from a man", () => {
    expect(defaultRequiredDocumentTypes({ gender: "male" })).toContain("military_certificate");
    expect(defaultRequiredDocumentTypes({ gender: "female" })).not.toContain("military_certificate");
    expect(defaultRequiredDocumentTypes({})).not.toContain("military_certificate");
  });

  it("asks for a driving licence only from a driver", () => {
    expect(defaultRequiredDocumentTypes({ isDriver: true })).toContain("driving_license");
    expect(defaultRequiredDocumentTypes({ isDriver: false })).not.toContain("driving_license");
    expect(defaultRequiredDocumentTypes({})).not.toContain("driving_license");
  });

  it("always asks for the core checklist regardless of gender/driver", () => {
    for (const t of CORE_REQUIRED_EMPLOYEE_DOCUMENT_TYPES) {
      expect(defaultRequiredDocumentTypes({})).toContain(t);
      expect(defaultRequiredDocumentTypes({ gender: "male", isDriver: true })).toContain(t);
    }
  });

  it("asks everyone for every paper but the experience certificate and \"other\"", () => {
    const required = defaultRequiredDocumentTypes({ gender: "male", isDriver: true });
    expect(required).toContain("work_contract");
    expect(required).not.toContain("experience_certificate");
    expect(required).not.toContain("other");
    expect(required).toContain("health_certificate");
    expect(required).toContain("work_experience_certificate");
    expect(required).toContain("company_policy");
  });

  it("requiredDocumentTypes uses the employee's own gender/isDriver when no override is set", () => {
    expect(requiredDocumentTypes({ gender: "male" })).toContain("military_certificate");
    expect(requiredDocumentTypes({ gender: "female" })).not.toContain("military_certificate");
    expect(requiredDocumentTypes({ isDriver: true })).toContain("driving_license");
  });

  it("a per-employee list cannot take a basic paper away", () => {
    expect(requiredDocumentTypes({ gender: "male", requiredDocuments: ["cv"] })).toEqual(requiredDocumentTypes({ gender: "male" }));
  });

  it("toggling back to the employee's own computed default clears the override (not the static company one)", () => {
    const driver = { isDriver: true };
    const withoutLicence = withRequirement(defaultRequiredDocumentTypes(driver), "driving_license", false, defaultRequiredDocumentTypes(driver));
    expect(withoutLicence).not.toBeNull();
    expect(withoutLicence).not.toContain("driving_license");
    const backToDefault = withRequirement(withoutLicence!, "driving_license", true, defaultRequiredDocumentTypes(driver));
    expect(backToDefault).toBeNull();
  });
});

import { readFileSync } from "node:fs";
import { isDriverEmployee, looksLikeDriver, optionalSlotTypes } from "@/lib/documents";
import { EMPLOYEE_DOCUMENT_TYPES as ALL_DOC_TYPES } from "@/lib/types";
import { CORE_REQUIRED_ACKNOWLEDGMENT_KEYS } from "@/lib/acknowledgments";
import { ar } from "@/lib/i18n/dictionaries/ar";

describe("driving licence is required for every driver", () => {
  it("a driver is the switch OR a job title that says driver, in Arabic or English", () => {
    expect(looksLikeDriver("سائق")).toBe(true);
    expect(looksLikeDriver("سواق نقل ثقيل")).toBe(true);
    expect(looksLikeDriver("Delivery Driver")).toBe(true);
    expect(looksLikeDriver("محاسب")).toBe(false);
    expect(looksLikeDriver(undefined)).toBe(false);
    expect(isDriverEmployee({ isDriver: true })).toBe(true);
    expect(isDriverEmployee({ jobTitle: "سائق " })).toBe(true);
    expect(isDriverEmployee({ jobTitle: "عامل مخزن" })).toBe(false);
  });

  it("a new driver (switch off, title says driver) has the licence in the required list and it shows as missing", () => {
    const emp = { gender: "male" as const, jobTitle: "سائق ", isDriver: false };
    expect(requiredDocumentTypes(emp)).toContain("driving_license");
    expect(missingDocumentTypes([], requiredDocumentTypes(emp))).toContain("driving_license");
  });

  it("the audit view lists who is missing it: a driver without the file is incomplete, with it complete for that paper", () => {
    const emp = { jobTitle: "سائق", requiredDocuments: undefined };
    const file = { id: "d1", employeeId: "e1", type: "driving_license" as const, fileUrl: "x", uploadedAt: "2026-12-10" };
    expect(missingDocumentTypes([], requiredDocumentTypes(emp))).toContain("driving_license");
    expect(missingDocumentTypes([file], requiredDocumentTypes(emp))).not.toContain("driving_license");
  });

  it("a non-driver is never asked for it, even from a stored list; a driver always is", () => {
    expect(requiredDocumentTypes({ jobTitle: "محاسب" })).not.toContain("driving_license");
    expect(requiredDocumentTypes({ jobTitle: "محاسب", requiredDocuments: ["driving_license"] })).not.toContain("driving_license");
    expect(requiredDocumentTypes({ jobTitle: "سائق", requiredDocuments: ["cv"] })).toContain("driving_license");
  });

  it("the missing-licence reminder for a new driver is in Arabic, and the licence has its label", () => {
    expect(ar.employees.driverLicenseReminder).toMatch(/رخصة القيادة/);
    expect(ar.documents.types.driving_license).toBe("رخصة القيادة");
  });

  it("saving an employee never depends on papers: the create and update actions do not look at missing documents", () => {
    const src = readFileSync("src/lib/actions/employees.ts", "utf8");
    expect(src).not.toMatch(/missingDocumentTypes|documentsComplete|requiredDocumentTypes/);
  });
});

describe("the work contract and the ID card are already on the list and unchanged", () => {
  it("both can be uploaded, with Arabic labels; both are core-required", () => {
    expect(ALL_DOC_TYPES).toContain("work_contract");
    expect(ALL_DOC_TYPES).toContain("national_id_photo");
    expect(ar.documents.types.national_id_photo).toBe("بطاقة الرقم القومي");
    expect(ar.documents.types.work_contract).toMatch(/عقد العمل/);
    expect(requiredDocumentTypes({})).toContain("national_id_photo");
    expect(requiredDocumentTypes({})).toContain("work_contract");
    expect(CORE_REQUIRED_ACKNOWLEDGMENT_KEYS).toContain("employment_terms");
    expect(ar.acknowledgments.slots.employment_terms).toBe("عقد عمل");
  });

  it("an optional slot like the experience certificate is listed for upload", () => {
    const shown = optionalSlotTypes(ALL_DOC_TYPES, requiredDocumentTypes({}), [], new Set(), true);
    expect(shown).toContain("experience_certificate");
  });
});
