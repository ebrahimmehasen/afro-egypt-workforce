import { describe, expect, it } from "vitest";
import { inapplicableDocumentTypes, optionalSlotTypes, requiredDocumentTypes, sortByImportance } from "@/lib/documents";

describe("required papers order and applicability", () => {
  it("sorts most important first, unknown types last", () => {
    expect(sortByImportance(["social_insurance_form", "cv", "other", "national_id_photo"])).toEqual([
      "national_id_photo",
      "cv",
      "social_insurance_form",
      "other",
    ]);
  });
  it("male: military certificate required and sorted in", () => {
    const r = requiredDocumentTypes({ gender: "male" });
    expect(r[0]).toBe("national_id_photo");
    expect(r).toContain("military_certificate");
  });
  it("female: military hidden even from a stored custom list", () => {
    expect(requiredDocumentTypes({ gender: "female" })).not.toContain("military_certificate");
    expect(requiredDocumentTypes({ gender: "female", requiredDocuments: ["cv", "military_certificate"] })).not.toContain("military_certificate");
    expect(inapplicableDocumentTypes({ gender: "female", isDriver: true })).toEqual(["military_certificate"]);
  });
  it("gender unset: nothing hidden, stored data untouched", () => {
    expect(inapplicableDocumentTypes({})).toEqual(["driving_license"]);
    expect(requiredDocumentTypes({ requiredDocuments: ["military_certificate"] })).toContain("military_certificate");
  });
});

describe("optional slots with a hidden type", () => {
  const all = ["cv", "military_certificate", "other"] as const;
  it("hides an empty inapplicable slot, even from a manager", () => {
    expect(optionalSlotTypes(all, [], ["military_certificate"], new Set(), true)).toEqual(["cv", "other"]);
  });
  it("still shows an inapplicable slot that already has a file, to everyone", () => {
    expect(optionalSlotTypes(all, [], ["military_certificate"], new Set(["military_certificate"]), false)).toEqual([
      "military_certificate",
    ]);
    expect(optionalSlotTypes(all, [], ["military_certificate"], new Set(["military_certificate"]), true)).toContain(
      "military_certificate",
    );
  });
  it("without a manager, only slots holding files show; required ones are never listed here", () => {
    expect(optionalSlotTypes(all, ["cv"], [], new Set(["cv", "other"]), false)).toEqual(["other"]);
  });
});
