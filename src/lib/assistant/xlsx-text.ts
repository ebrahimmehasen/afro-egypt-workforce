// The words and numbers of an Excel file, read straight from its XML. A small reader of our own rather than the xlsx package:
// the file may come from a stranger, and all that is needed is the text, so nothing of the file is ever interpreted.

type Entry = (name: string) => Buffer | null;

const MAX_SHEETS = 10;
const MAX_CHARS = 200_000;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e: string) => {
    if (e[0] !== "#") return ENTITIES[e];
    const code = e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
/** Every <t> inside a piece of XML, joined (a cell's text can be split into runs). */
const words = (xml: string) => unescape([...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(""));

/** Which cell styles show a number as a date or a time: the file stores those as a count of days. */
function dateStyles(xml: string): Set<number> {
  const custom = new Set<number>();
  for (const m of xml.matchAll(/<numFmt\s[^>]*>/g)) {
    const code = (attr(m[0], "formatCode") ?? "").replace(/&quot;[^&]*&quot;|\[[^\]]*\]|\\./g, "");
    if (/[ymdhs]/i.test(code)) custom.add(Number(attr(m[0], "numFmtId")));
  }
  const out = new Set<number>();
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? "";
  [...xfs.matchAll(/<xf\s[^>]*>/g)].forEach((m, i) => {
    const id = Number(attr(m[0], "numFmtId"));
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || custom.has(id)) out.add(i);
  });
  return out;
}

/** 45000.5 → "2023-03-15 12:00"; a bare fraction is a time of day. */
function dateText(serial: number): string {
  const iso = new Date(Math.round((serial - 25569) * 86_400) * 1000).toISOString();
  const time = iso.slice(11, 16);
  if (serial < 1) return time;
  return time === "00:00" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`;
}

const columnOf = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** All sheets as lines of tab-separated cells, each under its sheet's name; null when the file is not an Excel workbook. */
export function xlsxText(entry: Entry): string | null {
  const read = (name: string) => {
    try {
      return entry(name)?.toString("utf8") ?? null;
    } catch {
      return null;
    }
  };
  const book = read("xl/workbook.xml");
  if (!book) return null;
  const targets = new Map([...(read("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], "Id"), attr(m[0], "Target")]));
  const shared = [...(read("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => words(m[1]));
  const dates = dateStyles(read("xl/styles.xml") ?? "");

  const out: string[] = [];
  let size = 0;
  for (const s of [...book.matchAll(/<sheet\s[^>]*>/g)].slice(0, MAX_SHEETS)) {
    const target = targets.get(attr(s[0], "r:id"));
    const xml = target && read(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    if (!xml) continue;
    out.push(`## ${unescape(attr(s[0], "name") ?? "")}`);
    for (const row of xml.matchAll(/<row[\s>][\s\S]*?<\/row>/g)) {
      const cells: string[] = [];
      for (const c of row[0].matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = c[1] ?? "";
        const inner = c[2] ?? "";
        const raw = /<v>([^<]*)<\/v>/.exec(inner)?.[1];
        const type = attr(tag, "t");
        const value =
          type === "s" ? shared[Number(raw)] ?? "" : type === "inlineStr" ? words(inner) : raw === undefined ? "" : !type && dates.has(Number(attr(tag, "s"))) && Number(raw) >= 0 && Number(raw) < 2_958_466 ? dateText(Number(raw)) : unescape(raw);
        const at = columnOf(attr(tag, "r") ?? "");
        // an empty cell in between is not written in the file: keep the columns lined up
        while (at > cells.length && cells.length < 200) cells.push("");
        cells.push(value.replace(/[\t\r\n]+/g, " "));
      }
      const line = cells.join("\t").trimEnd();
      if (!line) continue;
      size += line.length;
      if (size > MAX_CHARS) return out.join("\n");
      out.push(line);
    }
  }
  return out.join("\n").trim() || null;
}
