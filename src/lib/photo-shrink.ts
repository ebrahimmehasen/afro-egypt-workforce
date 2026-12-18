import sharp from "sharp";

/**
 * A photo larger than the app keeps is made smaller on upload instead of being refused (the owner's request, 18 Dec
 * 2026): turned upright by the camera's own orientation tag, fitted inside PHOTO_MAX_SIDE pixels and saved again as a
 * JPEG. A photo already small enough is kept exactly as it came. The face is still found by the assistant afterwards
 * (photo-face.ts), so the avatar and the 4×6 print stay cut around it. Server-only (sharp).
 */
export const PHOTO_MAX_SIDE = 2000;
/** Photos at or under this size and PHOTO_MAX_SIDE are kept as uploaded. */
export const PHOTO_KEEP_BYTES = 2 * 1024 * 1024;
/** The largest photo accepted at all, before it is made smaller. */
export const MAX_PHOTO_UPLOAD_BYTES = 30 * 1024 * 1024;

export type ShrunkPhoto = { bytes: Uint8Array; mime: string; ext: string; shrunk: boolean };

/** `bytes` is an image whose type was already checked. Throws when sharp cannot read it. */
export async function shrinkPhoto(bytes: Uint8Array, mime: string, ext: string): Promise<ShrunkPhoto> {
  const meta = await sharp(bytes).metadata();
  const longest = Math.max(meta.width ?? 0, meta.height ?? 0);
  if (bytes.length <= PHOTO_KEEP_BYTES && longest <= PHOTO_MAX_SIDE) return { bytes, mime, ext, shrunk: false };
  const out = await sharp(bytes)
    .rotate()
    .resize(PHOTO_MAX_SIDE, PHOTO_MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
  return { bytes: new Uint8Array(out), mime: "image/jpeg", ext: "jpg", shrunk: true };
}
