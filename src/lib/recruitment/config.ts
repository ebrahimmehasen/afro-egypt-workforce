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
 * Of the allow-listed types above, the ones the in-system viewer can actually render: an image in an <img> tag.
 *
 * PDF is deliberately NOT here. It was tried in a sandboxed iframe (sandbox="", no allow-scripts, no
 * allow-same-origin) and measured against two real browsers: Chrome via the Claude-in-Chrome extension, and
 * the agent's own built-in browser pane. In both, the PDF failed to render inside the sandboxed frame — and
 * loosening the sandbox didn't fix it either: even sandbox="allow-scripts allow-same-origin" (the most
 * permissive combination, already more than this app should ever grant a stranger's uploaded file) still
 * failed in both browsers. Whatever blocks it — the browser's own handling of a sandboxed frame given
 * Content-Disposition: inline, or a content-blocking extension some real users run — the practical result is
 * the same: a confusing blank box with no error shown, for no security benefit once already loosened that far.
 * PDF stays a download, exactly as before this feature existed.
 */
export const PREVIEWABLE_DOCUMENT_MIMES = ["image/jpeg", "image/png"] as const;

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
