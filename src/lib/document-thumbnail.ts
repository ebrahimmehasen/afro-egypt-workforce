import path from "node:path";
import { readFile, writeFile, unlink } from "node:fs/promises";
import sharp from "sharp";
import { DOCUMENT_STORAGE_ROOT } from "@/lib/document-storage";
import { cropAround, type CropShape, type FaceBox } from "@/lib/photo-crop";
import { faceFile, queueFaceDetection, readFaceBox } from "@/lib/photo-face";

/**
 * Small square previews of uploaded photos (the personal-photo avatar beside the name). Showing the full upload there
 * would ship the original — up to 8 MB — once per row on every page load.
 *
 * The thumbnail is cached on disk right next to the original, as `<original>.thumb.webp`. It is built the first time it
 * is asked for. A PERSONAL photo is cut around the face the assistant finds (photo-face.ts); until that is known the
 * cut is sharp's own guess, and the cached preview is dropped as soon as the face is found. Server-only.
 */
const THUMB_SIZE = 160; // shown at 32–56px; the extra pixels keep it sharp on high-density screens
const PORTRAIT = { width: 600, height: 900 }; // 4×6 at 150 dpi

export const THUMBNAIL_CONTENT_TYPE = "image/webp";

function thumbnailPath(storageKey: string): string {
  return `${path.join(DOCUMENT_STORAGE_ROOT, storageKey)}.thumb.webp`;
}

/** The upright picture cut around the face. */
async function cut(storageKey: string, face: FaceBox, shape: CropShape, width: number, height: number) {
  const upright = await sharp(await readFile(path.join(DOCUMENT_STORAGE_ROOT, storageKey))).rotate().toBuffer({ resolveWithObject: true });
  return sharp(upright.data).extract(cropAround(upright.info.width, upright.info.height, face, shape)).resize(width, height, { fit: "cover" });
}

/** The thumbnail for the stored image at `storageKey`; builds and caches it on first use. `personal`: a face photo. */
export async function getDocumentThumbnail(storageKey: string, { personal = false }: { personal?: boolean } = {}): Promise<Buffer> {
  const cached = thumbnailPath(storageKey);
  const face = personal ? await readFaceBox(storageKey) : null;
  if (personal && face === undefined) queueFaceDetection(storageKey);
  try {
    return await readFile(cached);
  } catch {
    // not built yet — fall through
  }

  const image = face
    ? await cut(storageKey, face, "square", THUMB_SIZE, THUMB_SIZE)
    : sharp(await readFile(path.join(DOCUMENT_STORAGE_ROOT, storageKey)))
        .rotate() // honour the camera's EXIF orientation so phone photos aren't sideways
        .resize(THUMB_SIZE, THUMB_SIZE, { fit: "cover", position: "attention" });
  const thumb = await image.webp({ quality: 80 }).toBuffer();
  // a personal photo whose face is not known yet is not cached: the cut found a moment later must not be hidden by it
  if (face !== undefined) await writeFile(cached, thumb).catch(() => {}); // the cache is an optimisation, never a requirement
  return thumb;
}

/** A 4×6 print of a personal photo, around the face when known. */
export async function getPortrait(storageKey: string): Promise<Buffer> {
  const face = await readFaceBox(storageKey);
  if (face === undefined) queueFaceDetection(storageKey);
  const image = face
    ? await cut(storageKey, face, "portrait", PORTRAIT.width, PORTRAIT.height)
    : sharp(await readFile(path.join(DOCUMENT_STORAGE_ROOT, storageKey))).rotate().resize(PORTRAIT.width, PORTRAIT.height, { fit: "cover", position: "attention" });
  return image.jpeg({ quality: 90 }).toBuffer();
}

/** Drops what was derived from a file that is being deleted (best effort). */
export async function removeDocumentThumbnail(storageKey: string): Promise<void> {
  await unlink(thumbnailPath(storageKey)).catch(() => {});
  await unlink(faceFile(storageKey)).catch(() => {});
}
