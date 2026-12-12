import path from "node:path";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cropAround, parseFaceAnswer } from "@/lib/photo-crop";
import { DOCUMENT_STORAGE_ROOT } from "@/lib/document-storage";

/** Cutting personal photos around the face. The assistant is stood in for; the pictures are made here. */

const asked: { attachments?: unknown[]; toolToken: string; question: string }[] = [];
let reply = '{"face":{"x":0.7,"y":0.1,"w":0.2,"h":0.2}}';
vi.mock("@/lib/assistant/claude-bridge", () => ({
  streamClaude: async function* (opts: { attachments?: unknown[]; toolToken: string; question: string }) {
    asked.push(opts);
    yield { type: "done", answer: reply, toolsUsed: [] };
  },
}));

const { getDocumentThumbnail, getPortrait, removeDocumentThumbnail } = await import("@/lib/document-thumbnail");
const { faceQueueDone, readFaceBox } = await import("@/lib/photo-face");

const dir = `zz-photo-crop-test-${process.pid}`;
const key = (n: string) => path.posix.join(dir, n);
const abs = (n: string) => path.join(DOCUMENT_STORAGE_ROOT, key(n));

/** A grey 1000×800 picture with a red square where the "face" is (top right). */
const picture = async (name: string) =>
  sharp({ create: { width: 1000, height: 800, channels: 3, background: "#808080" } })
    .composite([{ input: await sharp({ create: { width: 200, height: 160, channels: 3, background: "#ff0000" } }).png().toBuffer(), left: 700, top: 80 }])
    .jpeg()
    .toFile(abs(name));

const centre = async (image: Buffer) => {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  const at = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
  return [data[at], data[at + 1]];
};

beforeAll(async () => {
  process.env.ASSISTANT_BRIDGE_SECRET = "test-only-secret";
  await mkdir(path.join(DOCUMENT_STORAGE_ROOT, dir), { recursive: true });
});
afterAll(async () => {
  delete process.env.ASSISTANT_BRIDGE_SECRET;
  await rm(path.join(DOCUMENT_STORAGE_ROOT, dir), { recursive: true, force: true });
});

describe("where to cut", () => {
  const face = { x: 0.4, y: 0.3, w: 0.2, h: 0.25 };

  it("centres a square on the face and keeps it inside the picture", () => {
    const c = cropAround(1000, 800, face, "square");
    expect(c.width).toBe(c.height);
    expect(Math.abs(c.left + c.width / 2 - 500)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.top + c.height / 2 - 340)).toBeLessThanOrEqual(1);
  });

  it("gives 4×6 room under the chin", () => {
    const c = cropAround(1000, 1600, face, "portrait");
    expect(c.width / c.height).toBeCloseTo(2 / 3, 2);
    expect(c.top + c.height).toBeGreaterThan((0.3 + 0.25) * 1600);
  });

  it("never leaves the picture, however close or to one side the face is", () => {
    for (const f of [{ x: 0, y: 0, w: 0.9, h: 0.9 }, { x: 0.85, y: 0.8, w: 0.15, h: 0.2 }]) {
      for (const shape of ["square", "portrait"] as const) {
        const c = cropAround(600, 400, f, shape);
        expect(c.left).toBeGreaterThanOrEqual(0);
        expect(c.top).toBeGreaterThanOrEqual(0);
        expect(c.left + c.width).toBeLessThanOrEqual(600);
        expect(c.top + c.height).toBeLessThanOrEqual(400);
      }
    }
  });

  it("trusts only a well-formed answer", () => {
    expect(parseFaceAnswer('sure: {"face":{"x":0.1,"y":0.1,"w":0.5,"h":0.5}}')).toEqual({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 });
    expect(parseFaceAnswer('{"face":null}')).toBeNull();
    for (const bad of ["no", "{", '{"face":{"x":2,"y":0,"w":1,"h":1}}', '{"face":{"x":0.9,"y":0,"w":0.5,"h":0.5}}', '{"other":1}']) {
      expect(parseFaceAnswer(bad)).toBeUndefined();
    }
  });
});

describe("a personal photo", () => {
  it("is shown at once, then cut around the face the assistant found; the upload is never changed", async () => {
    await picture("a.jpg");
    const before = await readFile(abs("a.jpg"));
    asked.length = 0;

    await getDocumentThumbnail(key("a.jpg"), { personal: true });
    await faceQueueDone();
    expect(await readFaceBox(key("a.jpg"))).toEqual({ x: 0.7, y: 0.1, w: 0.2, h: 0.2 });

    const [red, green] = await centre(await getDocumentThumbnail(key("a.jpg"), { personal: true }));
    expect(red).toBeGreaterThan(200);
    expect(green).toBeLessThan(80);
    const meta = await sharp(await getPortrait(key("a.jpg"))).metadata();
    expect([meta.width, meta.height]).toEqual([600, 900]);
    expect(await readFile(abs("a.jpg"))).toEqual(before);

    // asked once, with the picture only and no access to company data
    expect(asked).toHaveLength(1);
    expect(asked[0].toolToken).toBe("photo-crop-no-tools");
    expect(asked[0].attachments).toHaveLength(1);
    expect(asked[0].question).not.toContain("a.jpg");

    await removeDocumentThumbnail(key("a.jpg"));
    await expect(stat(`${abs("a.jpg")}.face.json`)).rejects.toThrow();
  });

  it("is never sent anywhere when it is another kind of document", async () => {
    await picture("id-card.jpg");
    asked.length = 0;
    await getDocumentThumbnail(key("id-card.jpg"));
    await faceQueueDone();
    expect(asked).toHaveLength(0);
  });

  it("with no face keeps the ordinary preview and is not asked about again", async () => {
    await picture("b.jpg");
    reply = '{"face":null}';
    asked.length = 0;
    await getDocumentThumbnail(key("b.jpg"), { personal: true });
    await faceQueueDone();
    await getDocumentThumbnail(key("b.jpg"), { personal: true });
    await faceQueueDone();
    expect(asked).toHaveLength(1);
  });
});
