import JSZip from "jszip";

/**
 * DOCX → oddiy matn (har paragraf — alohida qator).
 *
 * mammoth.extractRawText'dan farqli ravishda Word'ning AVTOMATIK RAQAMLASHI ham tiklanadi:
 * o'qituvchilar ko'pincha savollarni "1. 2. 3." va variantlarni "A) B) C)" ro'yxat sifatida yozadi —
 * bu raqam/harflar document.xml matnida YO'Q, faqat numbering.xml'da. Ularsiz parser savol va
 * variantlarni ajrata olmaydi.
 */

type Level = { fmt: string; text: string; start: number };

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

function attr(tag: string, name: string): string | null {
  return new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
}

/** numbering.xml: numId → (ilvl → format). */
function parseNumbering(xml: string | null): Map<string, Map<number, Level>> {
  const result = new Map<string, Map<number, Level>>();
  if (!xml) return result;
  const abstract = new Map<string, Map<number, Level>>();
  for (const m of xml.matchAll(
    /<w:abstractNum\b[^>]*w:abstractNumId="([^"]+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g,
  )) {
    const levels = new Map<number, Level>();
    for (const l of m[2]!.matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      const body = l[2]!;
      levels.set(Number(l[1]), {
        fmt: attr(/<w:numFmt\b[^>]*>/.exec(body)?.[0] ?? "", "w:val") ?? "decimal",
        text: decodeXml(attr(/<w:lvlText\b[^>]*>/.exec(body)?.[0] ?? "", "w:val") ?? ""),
        start: Number(attr(/<w:start\b[^>]*>/.exec(body)?.[0] ?? "", "w:val") ?? "1"),
      });
    }
    abstract.set(m[1]!, levels);
  }
  for (const m of xml.matchAll(/<w:num\b[^>]*w:numId="([^"]+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const abs = attr(/<w:abstractNumId\b[^>]*>/.exec(m[2]!)?.[0] ?? "", "w:val");
    if (abs && abstract.has(abs)) result.set(m[1]!, abstract.get(abs)!);
  }
  return result;
}

function roman(n: number): string {
  const map: [number, string][] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let out = "";
  for (const [v, s] of map)
    while (n >= v) {
      out += s;
      n -= v;
    }
  return out;
}

function formatCounter(n: number, fmt: string): string {
  switch (fmt) {
    case "upperLetter":
      return String.fromCharCode(64 + (((n - 1) % 26) + 1));
    case "lowerLetter":
      return String.fromCharCode(96 + (((n - 1) % 26) + 1));
    case "upperRoman":
      return roman(n);
    case "lowerRoman":
      return roman(n).toLowerCase();
    case "bullet":
    case "none":
      return "";
    default:
      return String(n);
  }
}

/** Paragraf ichidagi matn: <w:t>, tab, qator o'tishi. O'chirilgan (track changes) matn — tashlanadi. */
function paragraphText(p: string): string {
  const withoutDeleted = p.replace(/<w:del\b[\s\S]*?<\/w:del>/g, "");
  let out = "";
  for (const m of withoutDeleted.matchAll(
    /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g,
  )) {
    if (m[0] === "<w:tab/>") out += "\t";
    else if (m[0] === "<w:br/>" || m[0] === "<w:cr/>") out += "\n";
    else out += decodeXml(m[1] ?? "");
  }
  return out;
}

type NumRef = { numId: string | null; ilvl: number | null };

function readNumPr(xml: string | undefined): NumRef | null {
  if (!xml) return null;
  const numId = attr(/<w:numId\b[^>]*>/.exec(xml)?.[0] ?? "", "w:val");
  const ilvlRaw = attr(/<w:ilvl\b[^>]*>/.exec(xml)?.[0] ?? "", "w:val");
  if (numId === null && ilvlRaw === null) return null;
  return { numId, ilvl: ilvlRaw === null ? null : Number(ilvlRaw) };
}

/**
 * styles.xml: paragraf uslubidagi raqamlash ("List Number", "Ro'yxat" va h.k.).
 * Word ko'pincha raqamlashni paragrafga emas, USLUBGA yozadi; uslub boshqasidan meros olishi mumkin (basedOn).
 */
function parseStyleNumbering(xml: string | null): (styleId: string) => NumRef | null {
  const styles = new Map<string, { num: NumRef | null; basedOn: string | null }>();
  if (xml) {
    for (const m of xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
      const id = attr(m[1]!, "w:styleId");
      if (!id) continue;
      const body = m[2]!;
      styles.set(id, {
        num: readNumPr(/<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(body)?.[1]),
        basedOn: attr(/<w:basedOn\b[^>]*>/.exec(body)?.[0] ?? "", "w:val"),
      });
    }
  }
  return (styleId) => {
    const seen = new Set<string>();
    let numId: string | null = null;
    let ilvl: number | null = null;
    for (let cur: string | null = styleId; cur && !seen.has(cur);) {
      seen.add(cur);
      const st = styles.get(cur);
      if (!st) break;
      numId ??= st.num?.numId ?? null;
      ilvl ??= st.num?.ilvl ?? null;
      cur = st.basedOn;
    }
    return numId === null ? null : { numId, ilvl: ilvl ?? 0 };
  };
}

export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const doc = await zip.file("word/document.xml")?.async("string");
  if (!doc) throw new Error("word/document.xml topilmadi");
  const numbering = parseNumbering((await zip.file("word/numbering.xml")?.async("string")) ?? null);
  const styleNum = parseStyleNumbering(
    (await zip.file("word/styles.xml")?.async("string")) ?? null,
  );

  // Har bir ro'yxat (numId) uchun daraja hisoblagichlari
  const counters = new Map<string, number[]>();
  const lines: string[] = [];

  for (const m of doc.matchAll(/<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    const body = m[1] ?? "";
    let prefix = "";
    // Raqamlash: paragrafning o'zida (w:numPr) yoki uning uslubida (w:pStyle → styles.xml)
    const own = readNumPr(/<w:pPr>[\s\S]*?<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(body)?.[1]);
    const styleId = attr(/<w:pStyle\b[^>]*>/.exec(body)?.[0] ?? "", "w:val");
    const fromStyle = styleId ? styleNum(styleId) : null;
    const ref = own?.numId
      ? { numId: own.numId, ilvl: own.ilvl ?? fromStyle?.ilvl ?? 0 }
      : fromStyle
        ? { numId: fromStyle.numId, ilvl: own?.ilvl ?? fromStyle.ilvl ?? 0 }
        : null;
    if (ref) {
      const numId = ref.numId;
      const ilvl = ref.ilvl ?? 0;
      const levels = numId ? numbering.get(numId) : undefined;
      if (numId && numId !== "0" && levels) {
        const c = counters.get(numId) ?? [];
        for (let i = 0; i <= ilvl; i++)
          if (c[i] === undefined) c[i] = (levels.get(i)?.start ?? 1) - 1;
        c[ilvl] = (c[ilvl] ?? 0) + 1;
        c.length = ilvl + 1; // chuqurroq darajalar qaytadan boshlanadi
        counters.set(numId, c);
        const lvl = levels.get(ilvl);
        if (lvl && lvl.fmt !== "bullet" && lvl.fmt !== "none") {
          prefix = lvl.text.replace(/%(\d)/g, (_x, d: string) => {
            const li = Number(d) - 1;
            return formatCounter(c[li] ?? 1, levels.get(li)?.fmt ?? "decimal");
          });
          prefix = prefix ? `${prefix} ` : "";
        }
      }
    }
    lines.push(prefix + paragraphText(body));
  }
  return lines.join("\n");
}
