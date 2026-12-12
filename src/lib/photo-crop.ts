// Where to cut a personal photo so the face is in the middle. Pure sums, no files: the face box comes from the
// assistant (src/lib/photo-face.ts), the cutting is done with sharp (src/lib/document-thumbnail.ts).

/** A face (forehead to chin, cheek to cheek) as fractions 0..1 of the upright picture. */
export interface FaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CropShape = "square" | "portrait";

/** How much room goes around the face: crop height in face heights, width over height, and where the face's centre sits. */
const SHAPES: Record<CropShape, { heights: number; aspect: number; faceAt: number }> = {
  square: { heights: 1.8, aspect: 1, faceAt: 0.5 },
  // 4×6, the usual size for a file or a badge: room for the shoulders under the chin
  portrait: { heights: 2.4, aspect: 2 / 3, faceAt: 0.42 },
};

export function cropAround(imageWidth: number, imageHeight: number, face: FaceBox, shape: CropShape): { left: number; top: number; width: number; height: number } {
  const { heights, aspect, faceAt } = SHAPES[shape];
  let height = face.h * imageHeight * heights;
  let width = height * aspect;
  // never narrower than the face with a little air, and never larger than the picture (the shape is kept)
  const widest = face.w * imageWidth * 1.3;
  if (width < widest) {
    width = widest;
    height = width / aspect;
  }
  const shrink = Math.min(1, imageWidth / width, imageHeight / height);
  width = Math.max(1, Math.floor(width * shrink));
  height = Math.max(1, Math.floor(height * shrink));
  const clamp = (v: number, max: number) => Math.min(Math.max(Math.round(v), 0), max);
  return {
    left: clamp((face.x + face.w / 2) * imageWidth - width / 2, imageWidth - width),
    top: clamp((face.y + face.h / 2) * imageHeight - height * faceAt, imageHeight - height),
    width,
    height,
  };
}

const unit = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

/** The assistant's answer: a box, null when it says there is no face, undefined when the answer can't be trusted. */
export function parseFaceAnswer(answer: string): FaceBox | null | undefined {
  const json = answer.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return undefined;
  let value: { face?: unknown };
  try {
    value = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (value.face === null) return null;
  const f = value.face as Partial<FaceBox> | undefined;
  if (!f || !unit(f.x) || !unit(f.y) || !unit(f.w) || !unit(f.h) || f.w < 0.02 || f.h < 0.02 || f.x + f.w > 1.02 || f.y + f.h > 1.02) return undefined;
  return { x: f.x, y: f.y, w: f.w, h: f.h };
}
