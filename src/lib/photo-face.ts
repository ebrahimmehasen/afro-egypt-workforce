import path from "node:path";
import { access, readFile, unlink, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { DOCUMENT_STORAGE_ROOT } from "@/lib/document-storage";
import { streamClaude } from "@/lib/assistant/claude-bridge";
import { parseFaceAnswer, type FaceBox } from "@/lib/photo-crop";

// Server-only. Finds the face in an employee's PERSONAL photo (never any other document) with the assistant service, and
// keeps the box in a small file next to the photo (`<photo>.face.json`). The uploaded photo itself is never changed.
// Only a reduced copy of the picture leaves the app, with no name or any other detail about whose it is.

const fileOf = (storageKey: string) => path.join(DOCUMENT_STORAGE_ROOT, storageKey);
export const faceFile = (storageKey: string) => `${fileOf(storageKey)}.face.json`;

const QUESTION = [
  "This is an automatic step of the system, not a conversation. Find the main person's face in the attached photo, only to crop it.",
  'Answer with ONE JSON object and nothing else: {"face":{"x":0.0,"y":0.0,"w":0.0,"h":0.0}} where x,y is the top-left corner and w,h the size of the face',
  'from the top of the forehead to the chin, each as a fraction (0 to 1) of the picture. If there is no human face, answer {"face":null}.',
  "Do not describe or identify anyone. Do not use any tool.",
].join(" ");

/** undefined = not looked at yet; null = looked, no face. */
export async function readFaceBox(storageKey: string): Promise<FaceBox | null | undefined> {
  try {
    return parseFaceAnswer(await readFile(faceFile(storageKey), "utf8"));
  } catch {
    return undefined;
  }
}

async function detect(storageKey: string): Promise<void> {
  const small = await sharp(await readFile(fileOf(storageKey))).rotate().resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  let answer = "";
  for await (const event of streamClaude({
    question: QUESTION,
    history: [],
    context: { userName: "system", today: new Date().toISOString().slice(0, 10), locale: "en", snapshot: {} },
    // not a real token: this question gets no access to any company data
    toolToken: "photo-crop-no-tools",
    attachments: [{ name: "photo.jpg", kind: "image", mediaType: "image/jpeg", data: small.toString("base64") }],
  })) {
    if (event.type === "done") answer = event.answer;
  }
  const face = parseFaceAnswer(answer);
  if (face === undefined) throw new Error("unreadable answer");
  await access(fileOf(storageKey)); // deleted meanwhile: keep nothing
  await writeFile(faceFile(storageKey), JSON.stringify({ face }));
  // the preview made before the face was known is rebuilt on the next request
  await unlink(`${fileOf(storageKey)}.thumb.webp`).catch(() => {});
}

// one photo at a time, so a page of new photos never crowds out the admin's own questions
const queued = new Set<string>();
let chain: Promise<void> = Promise.resolve();

/** Looks for the face in the background. Safe to call often; a failure is tried again only after a restart. */
export function queueFaceDetection(storageKey: string): void {
  if (!process.env.ASSISTANT_BRIDGE_SECRET || queued.has(storageKey)) return;
  queued.add(storageKey);
  chain = chain.then(() =>
    detect(storageKey).then(
      () => void queued.delete(storageKey),
      (e) => console.error("[photo-crop] failed:", e instanceof Error ? e.message : e),
    ),
  );
}

/** Tests only: resolves when everything queued so far is finished. */
export const faceQueueDone = () => chain;
