import path from "node:path";
import { Worker } from "node:worker_threads";
import sharp from "sharp";

// Server-only: the pages of a PDF as pictures. Pictures rather than the PDF's text, because a scanned CV has no text and
// Arabic text often comes out of a PDF broken. The file may come from a stranger (the public apply form), so it is opened
// in a worker with a time limit: a file made to hang the reader loses its worker, and the system never notices.

export const MAX_PDF_PAGES = 5;
const LONG_SIDE = 1500;
const TIME_LIMIT_MS = 20_000;

const WORKER = `
const { parentPort, workerData } = require("node:worker_threads");
const { PDFiumLibrary } = require("node:module").createRequire(workerData.from)("@hyzyla/pdfium");
(async () => {
  const doc = await (await PDFiumLibrary.init()).loadDocument(workerData.bytes);
  const total = doc.getPageCount();
  const pages = [];
  for (let i = 0; i < Math.min(total, workerData.maxPages); i++) {
    const page = doc.getPage(i);
    const { originalWidth: w, originalHeight: h } = page.getOriginalSize();
    const scale = workerData.longSide / Math.max(w, h, 1);
    const r = await page.render({ width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), renderFormFields: true });
    pages.push({ width: r.width, height: r.height, data: Uint8Array.from(r.data) });
    page.close();
  }
  parentPort.postMessage({ total, pages });
})().catch(() => parentPort.postMessage(null));
`;

type Rendered = { total: number; pages: { width: number; height: number; data: Uint8Array }[] } | null;

/** The first pages as JPEGs and how many there are in all; null when the file can't be opened (damaged, locked, or too slow). */
export async function pdfPages(bytes: Uint8Array, timeLimitMs = TIME_LIMIT_MS): Promise<{ total: number; pages: Buffer[] } | null> {
  const worker = new Worker(WORKER, {
    eval: true,
    workerData: { bytes: Uint8Array.from(bytes), from: path.join(process.cwd(), "package.json"), maxPages: MAX_PDF_PAGES, longSide: LONG_SIDE },
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    const out = await new Promise<Rendered>((resolve) => {
      timer = setTimeout(() => resolve(null), timeLimitMs);
      worker.once("message", resolve);
      worker.once("error", (e) => {
        console.error("[assistant] the PDF reader failed:", e.message);
        resolve(null);
      });
      worker.once("exit", () => resolve(null));
    });
    if (!out || out.pages.length === 0) return null;
    const pages = await Promise.all(
      out.pages.map((p) => sharp(p.data, { raw: { width: p.width, height: p.height, channels: 4 } }).flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer()),
    );
    return { total: out.total, pages };
  } finally {
    clearTimeout(timer);
    void worker.terminate();
  }
}
