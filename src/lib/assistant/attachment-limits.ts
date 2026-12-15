// What the assistant accepts as an attachment. No server code here: the chat window reads these too.

export const ATTACHMENT_LIMITS = {
  files: 3,
  fileBytes: 5 * 1024 * 1024,
  totalBytes: 10 * 1024 * 1024,
  /** Characters of one Word, Excel or text file that reach the model; the rest is cut and said to be cut. */
  textChars: 60_000,
} as const;

export const ATTACHMENT_ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf,.docx,.xlsx,.csv,.txt";
