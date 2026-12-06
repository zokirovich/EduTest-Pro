import { normalizeApostrophes } from "./normalize";
import {
  OPTION_LETTERS,
  TRUE_FALSE_OPTIONS,
  type Difficulty,
  type DraftQuestion,
  type Issue,
} from "./types";

/**
 * Erkin matndan (TXT, DOCX, PDF matn qatlami) savollarni ajratish.
 *
 * Qo'llab-quvvatlanadigan ko'rinishlar:
 *   Savol:    "1. Matn", "1) Matn", "1-savol. Matn", "Savol 1: Matn", raqamsiz (bo'sh qator bilan ajratilgan) bloklar;
 *             ko'p qatorli savol matni.
 *   Variant:  "A) ...", "A. ...", "a) ...", "(A) ...", "A: ...", bir qatorda bir nechta variant ("A) 4   B) 5");
 *             to'g'ri variant belgisi: oldida "*", "+", "#" yoki oxirida "*" / "(to'g'ri)".
 *   Javob:    "TO'G'RI JAVOB: B", "To‘g‘ri javob - b", "Javob: B", "Answer: B", "Correct: B", "Ответ: Б",
 *             "Javob: 2" (raqam), "Javob: Toshkent" (variant matni), "Javob: To'g'ri" (T/F).
 *   T/F:      variantlar "To'g'ri / Noto'g'ri", "True / False", "Ha / Yo'q", "Верно / Неверно" yoki
 *             variantsiz savol + "Javob: to'g'ri".
 *   Meta:     "Mavzu: ...", "Fan: ...", "Qiyinlik: oson|o'rta|qiyin", "Ball: 2" (savol ichida).
 * Apostrof turlari (' ‘ ’ ʻ ʼ `) barcha belgilarda teng ko'riladi.
 */

const CYRILLIC_LETTERS: Record<string, string> = { А: "A", Б: "B", В: "C", Г: "D", Д: "E" };

/** Savol boshlanishi. 1-guruh: raqam, 2-guruh: matn. */
const QUESTION_PATTERNS: RegExp[] = [
  /^(?:savol|question|вопрос)\s*[№#]?\s*(\d{1,4})\s*[.):\-–]?(?:\s+(.*))?$/i,
  /^(\d{1,4})\s*-?\s*(?:savol|question)\s*[.):\-–]?(?:\s+(.*))?$/i,
  // "1. Matn", "1) Matn"; "3.14 soni" — savol EMAS (ajratgichdan keyin bo'sh joy shart)
  /^[№#]?\s*(\d{1,4})\s*[.)](?:\s+(.*))?$/,
];

/** Variant: belgi (ixtiyoriy) + harf + ajratgich. */
const OPTION_START = /^([*+#])?\s*\(?([A-Ea-eАБВГДабвгд])\s*[).:]\s*(.*)$/;

/**
 * Bir qatordagi bir nechta variant: "A) 4   B) 5   C) 6". Keyingi variant faqat ketma-ket harf
 * (B, C, ...) va birinchisi bilan bir xil registrda bo'lsa ajratiladi — "A) a) ichidagi matn" buzilmaydi.
 */
function splitInlineOptions(line: string): string[] {
  const first = OPTION_START.exec(line);
  if (!first) return [line];
  const upper = first[2] === first[2]!.toUpperCase();
  let expected = letterIndex(first[2]!) + 1;
  const cuts = [0];
  for (const m of line.matchAll(/\s[*+#]?\(?([A-Ea-eАБВГДабвгд])[).](?=\s)/g)) {
    const letter = m[1]!;
    if ((letter === letter.toUpperCase()) !== upper) continue;
    if (letterIndex(letter) === expected) {
      cuts.push(m.index + 1);
      expected++;
    }
  }
  return cuts.map((c, i) => line.slice(c, cuts[i + 1]).trim()).filter(Boolean);
}

const ANSWER_LABEL =
  /^(?:to'g'ri\s+javob|to'g'ri\s+variant|javob|kalit|answer|correct(?:\s+answer)?|правильный\s+ответ|ответ)\s*[:\-–=]\s*(.+)$/i;

const META_PATTERNS: { key: "topic" | "subject" | "difficulty" | "points"; re: RegExp }[] = [
  { key: "topic", re: /^(?:mavzu|topic|тема)\s*[:\-–]\s*(.+)$/i },
  { key: "subject", re: /^(?:fan|subject|предмет)\s*[:\-–]\s*(.+)$/i },
  {
    key: "difficulty",
    re: /^(?:qiyinlik(?:\s+darajasi)?|daraja|difficulty|сложность)\s*[:\-–]\s*(.+)$/i,
  },
  { key: "points", re: /^(?:ball|points?|score|балл(?:ы)?)\s*[:\-–]\s*(.+)$/i },
];

const TRUE_WORDS = ["to'g'ri", "true", "ha", "yes", "верно", "правда", "да", "t"];
const FALSE_WORDS = ["noto'g'ri", "false", "yo'q", "no", "неверно", "ложь", "нет", "f"];

function norm(s: string): string {
  return normalizeApostrophes(s)
    .toLowerCase()
    .replace(/[.!]+$/, "")
    .trim();
}

export function parseDifficulty(value: string): Difficulty | null {
  const v = norm(value);
  if (["oson", "easy", "1", "легкий", "лёгкий", "low", "past"].includes(v)) return "easy";
  if (["o'rta", "orta", "medium", "2", "средний", "normal", "o'rtacha"].includes(v))
    return "medium";
  if (["qiyin", "hard", "3", "сложный", "high", "yuqori", "murakkab"].includes(v)) return "hard";
  return null;
}

export function parsePoints(value: string): number | null {
  const n = Number(
    value
      .replace(",", ".")
      .replace(/\s*(ball|балл|points?)\s*$/i, "")
      .trim(),
  );
  return Number.isFinite(n) && n > 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
}

function letterIndex(letter: string): number {
  const up = letter.toUpperCase();
  const latin = CYRILLIC_LETTERS[up] ?? up;
  return OPTION_LETTERS.indexOf(latin as (typeof OPTION_LETTERS)[number]);
}

/** "B", "b)", "2", "Toshkent", "to'g'ri" → variant indeksi. */
export function resolveAnswer(raw: string, options: readonly string[]): number | null {
  const value = raw.trim().replace(/[.;,]+$/, "");
  const letter =
    /^\(?([A-Ea-eАБВГДабвгд])\)?$/.exec(value) ?? /^\(?([A-Ea-eАБВГДабвгд])\s*[).:]/.exec(value);
  if (letter) {
    const idx = letterIndex(letter[1]!);
    return idx >= 0 ? idx : null;
  }
  if (/^\d$/.test(value)) {
    const n = Number(value);
    return n >= 1 && n <= 5 ? n - 1 : null;
  }
  const v = norm(value);
  const byText = options.findIndex((o) => norm(o) === v);
  if (byText >= 0) return byText;
  if (TRUE_WORDS.includes(v)) return trueFalseIndex(options, true);
  if (FALSE_WORDS.includes(v)) return trueFalseIndex(options, false);
  return null;
}

function trueFalseIndex(options: readonly string[], value: boolean): number | null {
  if (options.length === 0) return value ? 0 : 1; // variantsiz T/F: standart [To'g'ri, Noto'g'ri]
  const words = value ? TRUE_WORDS : FALSE_WORDS;
  const idx = options.findIndex((o) => words.includes(norm(o)));
  return idx >= 0 ? idx : null;
}

/** Ikki variant to'g'ri/noto'g'ri juftligimi? */
export function isTrueFalsePair(options: readonly string[]): boolean {
  if (options.length !== 2) return false;
  const a = norm(options[0]!);
  const b = norm(options[1]!);
  return (
    (TRUE_WORDS.includes(a) && FALSE_WORDS.includes(b)) ||
    (FALSE_WORDS.includes(a) && TRUE_WORDS.includes(b))
  );
}

type Building = {
  number: number | null;
  textLines: string[];
  options: { letter: number; text: string; marked: boolean }[];
  answerRaw: string | null;
  meta: {
    topic: string | null;
    subject: string | null;
    difficulty: string | null;
    points: string | null;
  };
  /** Variant yoki javobdan keyin bo'sh qator ko'rildimi (raqamsiz yangi savolni ajratish uchun). */
  closedByBlank: boolean;
};

function newBuilding(number: number | null, firstLine: string): Building {
  return {
    number,
    textLines: firstLine ? [firstLine] : [],
    options: [],
    answerRaw: null,
    meta: { topic: null, subject: null, difficulty: null, points: null },
    closedByBlank: false,
  };
}

function matchQuestion(line: string): { number: number; text: string } | null {
  for (const re of QUESTION_PATTERNS) {
    const m = re.exec(line);
    if (m) return { number: Number(m[1]), text: (m[2] ?? "").trim() };
  }
  return null;
}

const TRAILING_MARK = /\s*(?:\*+|\((?:to['‘’ʻʼ`]g['‘’ʻʼ`]ri|correct|верно)\))\s*$/i;

/** Variant oxiridagi to'g'ri javob belgisi: "Toshkent *", "Toshkent (to'g'ri)". */
function stripMark(text: string): { text: string; marked: boolean } {
  const m = TRAILING_MARK.exec(text);
  return m
    ? { text: text.slice(0, m.index).trim(), marked: true }
    : { text: text.trim(), marked: false };
}

function finish(b: Building, index: number): DraftQuestion {
  const issues: Issue[] = [];
  const text = b.textLines.join("\n").trim();
  const source = b.number !== null ? `${b.number}-savol` : `${index + 1}-blok`;

  // Variantlar: harf tartibida; bir harf ikki marta bo'lsa — oxirgisi.
  const sorted = [...b.options].sort((x, y) => x.letter - y.letter);
  const letters = sorted.map((o) => o.letter);
  for (let i = 0; i < letters.length; i++) {
    if (letters[i] !== i) {
      issues.push({
        level: "warning",
        code: "LETTER_GAP",
        message: `Variant harflari ketma-ket emas: ${letters.map((l) => OPTION_LETTERS[l]).join(", ")}`,
      });
      break;
    }
  }
  let options = sorted.map((o) => o.text);

  // To'g'ri javob: belgi (*, +) va/yoki "Javob:" qatori
  const markedIdx = sorted.map((o, i) => (o.marked ? i : -1)).filter((i) => i >= 0);
  let correct: number | null = null;
  if (markedIdx.length > 1) {
    issues.push({
      level: "error",
      code: "MULTIPLE_ANSWERS",
      message: `Bir nechta to'g'ri javob belgilangan: ${markedIdx.map((i) => OPTION_LETTERS[i]).join(", ")}`,
    });
  } else if (markedIdx.length === 1) {
    correct = markedIdx[0]!;
  }

  let type: DraftQuestion["type"] = "mcq";
  if (options.length === 0 && b.answerRaw !== null) {
    const v = norm(b.answerRaw);
    if (TRUE_WORDS.includes(v) || FALSE_WORDS.includes(v)) {
      type = "true_false";
      options = [...TRUE_FALSE_OPTIONS];
    }
  } else if (isTrueFalsePair(options)) {
    type = "true_false";
  }

  const multi =
    b.answerRaw !== null &&
    /^[A-Ea-e]\s*(?:[,;/&]|\s+va\s+|\s+and\s+)\s*[A-Ea-e]/.test(b.answerRaw.trim());
  if (multi) {
    issues.push({
      level: "error",
      code: "MULTIPLE_ANSWERS",
      message: `Bir nechta to'g'ri javob ko'rsatilgan: "${b.answerRaw!.trim()}" — faqat bittasi bo'lishi kerak`,
    });
  } else if (b.answerRaw !== null) {
    const fromLine = resolveAnswer(b.answerRaw, options);
    if (fromLine === null) {
      const letter = /^\(?([A-Ea-eАБВГДабвгд])\)?\.?$/.exec(b.answerRaw.trim());
      issues.push(
        letter
          ? {
              level: "error",
              code: "ANSWER_OUT_OF_RANGE",
              message: `To'g'ri javob (${b.answerRaw.trim().toUpperCase()}) variantlar orasida yo'q`,
            }
          : {
              level: "error",
              code: "NO_ANSWER",
              message: `To'g'ri javob aniqlanmadi: "${b.answerRaw.trim()}"`,
            },
      );
    } else if (correct !== null && correct !== fromLine) {
      issues.push({
        level: "error",
        code: "ANSWER_CONFLICT",
        message: `Belgilangan variant (${OPTION_LETTERS[correct]}) va "Javob" qatori (${OPTION_LETTERS[fromLine]}) mos emas`,
      });
    } else {
      correct = fromLine;
    }
  }

  return {
    number: b.number,
    source,
    text,
    type,
    options,
    correct,
    subject: b.meta.subject,
    topic: b.meta.topic,
    difficulty: b.meta.difficulty ? parseDifficulty(b.meta.difficulty) : null,
    points: b.meta.points ? parsePoints(b.meta.points) : null,
    parseIssues: [
      ...issues,
      ...(b.meta.difficulty && !parseDifficulty(b.meta.difficulty)
        ? [
            {
              level: "warning" as const,
              code: "BAD_DIFFICULTY" as const,
              message: `Qiyinlik tushunilmadi: "${b.meta.difficulty}" — standart qiymat olinadi`,
            },
          ]
        : []),
      ...(b.meta.points && parsePoints(b.meta.points) === null
        ? [
            {
              level: "warning" as const,
              code: "BAD_POINTS" as const,
              message: `Ball noto'g'ri: "${b.meta.points}" — standart qiymat olinadi`,
            },
          ]
        : []),
    ],
  };
}

/** Matndan savollar. Bo'sh/izoh qatorlar o'tkazib yuboriladi. */
export function parseQuestionsText(input: string): DraftQuestion[] {
  const lines = input
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/\u200B|\uFEFF/g, "")
    .split("\n")
    .map((l) => l.replace(/\t/g, "  ").trimEnd());

  const out: Building[] = [];
  let cur: Building | null = null;
  let blankSinceLast = false;

  const push = () => {
    if (cur && (cur.textLines.length > 0 || cur.options.length > 0)) out.push(cur);
    cur = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^[-=_*~]{3,}$/.test(line)) {
      blankSinceLast = true;
      if (cur && (cur.options.length > 0 || cur.answerRaw !== null)) cur.closedByBlank = true;
      continue;
    }
    const lineN = normalizeApostrophes(line);

    // 1) Javob qatori
    const ans = ANSWER_LABEL.exec(lineN);
    if (ans && cur) {
      cur.answerRaw = line.slice(line.length - ans[1]!.length).trim();
      blankSinceLast = false;
      continue;
    }

    // 2) Meta qatorlar
    const meta = cur
      ? META_PATTERNS.map((p) => ({ key: p.key, m: p.re.exec(lineN) })).find((x) => x.m)
      : undefined;
    if (meta && cur && meta.m) {
      cur.meta[meta.key] = line.slice(line.length - meta.m[1]!.length).trim();
      blankSinceLast = false;
      continue;
    }

    // 3) Variant qatori (faqat savol boshlangandan keyin)
    const opt = OPTION_START.exec(line);
    const curOptCount: number = cur ? (cur as Building).options.length : 0;
    // Bo'sh qatordan keyin ham ketma-ket KEYINGI harf (masalan B dan keyin C) — o'sha savolning davomi:
    // PDF sahifa chegarasi yoki variantlar orasidagi bo'sh qator savolni bo'lib yubormasin.
    const continuesOptions =
      opt !== null &&
      cur !== null &&
      curOptCount > 0 &&
      letterIndex(opt[2]!) === (cur as Building).options[curOptCount - 1]!.letter + 1;
    if (opt && cur && (!(cur as Building).closedByBlank || continuesOptions)) {
      (cur as Building).closedByBlank = false;
      const firstIdx = letterIndex(opt[2]!);
      // "A." bilan boshlanadigan oddiy gapni (masalan "A. Navoiy ...") variantdan ajratish:
      // birinchi variant faqat "A" bo'lishi kerak, keyingilari — ketma-ket.
      const expected =
        curOptCount === 0 ? 0 : (cur as Building).options[curOptCount - 1]!.letter + 1;
      if (firstIdx === expected || (curOptCount > 0 && firstIdx > expected && firstIdx <= 4)) {
        for (const part of splitInlineOptions(line)) {
          const m = OPTION_START.exec(part);
          if (!m) continue;
          const { text, marked } = stripMark(m[3] ?? "");
          (cur as Building).options.push({
            letter: letterIndex(m[2]!),
            text,
            marked: Boolean(m[1]) || marked,
          });
        }
        blankSinceLast = false;
        continue;
      }
    }

    // 4) Yangi savol (raqamli)
    const q = matchQuestion(line);
    if (q) {
      push();
      cur = newBuilding(q.number, q.text);
      blankSinceLast = false;
      continue;
    }

    // 5) Davom etuvchi matn
    if (cur) {
      const c = cur as Building;
      if (c.closedByBlank || (blankSinceLast && (c.options.length > 0 || c.answerRaw !== null))) {
        // Variantlardan keyin bo'sh qator + oddiy matn → raqamsiz yangi savol
        push();
        cur = newBuilding(null, line);
      } else if (c.options.length === 0) {
        c.textLines.push(line);
      } else {
        // Ko'p qatorli variant
        const last = c.options[c.options.length - 1]!;
        last.text = `${last.text} ${line}`.trim();
      }
    } else {
      cur = newBuilding(null, line);
    }
    blankSinceLast = false;
  }
  push();

  // Sarlavha kabi bitta qatorli, variant/javobsiz blokni (masalan "Matematika testi") tashlaymiz,
  // agar u birinchi blok bo'lsa va raqamsiz bo'lsa.
  const result = out.filter(
    (b, i) =>
      !(
        i === 0 &&
        b.number === null &&
        b.options.length === 0 &&
        b.answerRaw === null &&
        out.length > 1
      ),
  );
  return result.map((b, i) => finish(b, i));
}
