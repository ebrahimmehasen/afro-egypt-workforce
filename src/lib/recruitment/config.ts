// Every limit of the public application form lives here, in one place (no number is repeated in the code that uses it).
// Client-safe: no Node built-ins, so the form can show the same limits the server enforces.

/** The certificates an applicant may attach: only these types, checked by the declared type AND the file's first bytes. */
export const APPLICATION_FILE_TYPES = [
  { mime: "application/pdf", ext: "pdf", magic: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  { mime: "image/jpeg", ext: "jpg", magic: [0xff, 0xd8, 0xff] },
  { mime: "image/png", ext: "png", magic: [0x89, 0x50, 0x4e, 0x47] },
  // a CV is often a Word file: .docx is a zip (PK), .doc is an OLE2 file
  { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx", magic: [0x50, 0x4b, 0x03, 0x04] },
  { mime: "application/msword", ext: "doc", magic: [0xd0, 0xcf, 0x11, 0xe0] },
] as const;
export const APPLICATION_ACCEPT_ATTR = ".pdf,.doc,.docx,.jpg,.jpeg,.png";

/**
 * Of the allow-listed types above, the ones the in-system viewer renders: an image in an <img>, a PDF in an
 * <iframe> — the same two ways the employee-document viewer (FilePreview) already renders files, re-used here
 * per management's decision of Dec 2. A Word file still shows no preview, only a download.
 *
 * History: PDF was first tried with the response's sandbox CSP kept on, and the browser's PDF viewer stayed
 * blank in every tested browser — that CSP is exactly what disables it. The employee-document route has never
 * sent that header, which is why PDFs render there. Serving applicant PDFs inline therefore drops the sandbox
 * CSP for that response (see inlineDocumentHeaders); the practical exposure is the one management already
 * accepted for employee documents, with the browser's own PDF viewer doing the rendering.
 */
export const PREVIEWABLE_DOCUMENT_MIMES = ["image/jpeg", "image/png", "application/pdf"] as const;

/**
 * The response headers for serving one applicant document inline (the exact employee-document approach):
 * a fixed allow-listed type, inline disposition, nosniff. Images also keep the sandbox CSP (an <img> renders
 * fine under it, and it defangs the bytes completely); a PDF goes without it, because that header is what
 * disables the browser's built-in PDF viewer. Anything not previewable never reaches here (the route 400s).
 */
export function inlineDocumentHeaders(mime: string, fileName: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": mime,
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  };
  if (mime !== "application/pdf") headers["Content-Security-Policy"] = "default-src 'none'; sandbox";
  return headers;
}

/** Whether the viewer may show this mime inline instead of only offering a download. Checked again on the
 * server (the route) before it ever sends inline bytes — this is only for the button/dialog in the UI. */
export function isPreviewableMime(mime: string): boolean {
  return (PREVIEWABLE_DOCUMENT_MIMES as readonly string[]).includes(mime);
}

export const RECRUITMENT_LIMITS = {
  /** One certificate, in bytes. */
  maxFileBytes: 3 * 1024 * 1024,
  /** Certificates per application. */
  maxFiles: 5,
  /** The whole request: the files plus room for the text fields. The route refuses a larger body before reading it. */
  maxRequestBytes: 3 * 1024 * 1024 * 5 + 256 * 1024,
  /** Applications one address may send per window, and the window. */
  perIpLimit: 5,
  perIpWindowMs: 60 * 60 * 1000,
  /** Applications the whole form accepts per window (bounds a flood from many, or spoofed, addresses). */
  globalLimit: 300,
  globalWindowMs: 60 * 60 * 1000,
  /** Text fields. */
  maxName: 120,
  maxPhone: 20,
  minPhoneDigits: 7,
  maxEmail: 160,
  nationalIdLength: 14,
  maxCity: 120,
  maxEducation: 190,
  maxExperience: 4000,
  maxExpectedSalary: 1_000_000,
  maxFileName: 120,
  /** Notes HR keeps on an application. */
  maxNote: 4000,
  maxJobTitle: 190,
  /** The job an applicant types when they choose "another job". */
  maxOtherJob: 190,
  /** The same phone applying for the same job again inside this window is the same application. */
  duplicateWindowMs: 24 * 60 * 60 * 1000,
  /** The CV field takes exactly one file. */
  maxCvFiles: 1,
  maxJobDescription: 4000,
} as const;

/** The status an application can have, in the order HR works through them. */
export const APPLICATION_STATUSES = ["new", "reviewed", "shortlisted", "rejected", "hired"] as const;
export type ApplicationStatusKey = (typeof APPLICATION_STATUSES)[number];

/** The name of the hidden trap field. A person never sees it; a bot that fills every input does. */
export const HONEYPOT_FIELD = "website";
