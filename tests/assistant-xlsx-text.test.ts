import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { readAttachment } from "@/lib/assistant/attachments";

const workbook = () => {
  const book = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([["الاسم", "تاريخ", "مبلغ"], ["أحمد & علي", null, 1500.5]]);
  ws["B2"] = { t: "n", v: 46371, z: "yyyy-mm-dd" };
  XLSX.utils.book_append_sheet(book, ws, "كشف");
  return XLSX.write(book, { bookType: "xlsx", type: "buffer", compression: true }) as Buffer;
};

describe("attached tables and text files", () => {
  it("reads an Excel file: names, real dates and numbers, columns lined up", () => {
    const a = readAttachment("x.xlsx", workbook());
    expect(a).toMatchObject({ kind: "text", text: "## كشف\nالاسم\tتاريخ\tمبلغ\nأحمد & علي\t2026-12-15\t1500.5" });
  });
  it("reads CSV in UTF-8 and in Arabic Windows", () => {
    expect(readAttachment("a.csv", Buffer.from("اسم,1"))).toMatchObject({ text: "اسم,1" });
    expect(readAttachment("a.csv", Buffer.from([0xc7, 0xd3, 0xe3, 0x2c, 0x31]))).toMatchObject({ text: "اسم,1" });
  });
  it("refuses a program, whatever it is called", () => {
    expect(readAttachment("a.txt", Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]))).toBeNull();
    expect(readAttachment("a.exe", Buffer.from("text"))).toBeNull();
    expect(readAttachment("a.zip", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]))).toBeNull();
  });
});
