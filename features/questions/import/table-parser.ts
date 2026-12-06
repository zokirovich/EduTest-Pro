import { normalizeApostrophes } from "./normalize";
import { isTrueFalsePair, parseDifficulty, parsePoints, resolveAnswer } from "./text-parser";
import { TRUE_FALSE_OPTIONS, type DraftQuestion, type Issue } from "./types";

/**
 * XLSX/CSV: har bir qator — bitta savol. Ustunlar sarlavha bo'yicha avtomatik topiladi,
 * foydalanuvchi esa import oynasida "ustun xaritasi"ni o'zgartira oladi.
 */
export const TABLE_FIELDS = [
  "text",
  "optionA",
  "optionB",
  "optionC",
  "optionD",
  "optionE",
  "answer",
  "type",
  "subject",
  "topic",
  "difficulty",
  "points",
] as const;
export type TableField = (typeof TABLE_FIELDS)[number];

/** Maydon → ustun indeksi (null — ishlatilmaydi). */
export type ColumnMapping = Record<TableField, number | null>;

export const FIELD_LABELS: Record<TableField, string> = {
  text: "Savol matni",
  optionA: "A variant",
  optionB: "B variant",
  optionC: "C variant",
  optionD: "D variant",
  optionE: "E variant",
  answer: "To'g'ri javob",
  type: "Savol turi",
  subject: "Fan",
  topic: "Mavzu",
  difficulty: "Qiyinlik",
  points: "Ball",
};

const ALIASES: Record<TableField, string[]> = {
  text: [
    "savol",
    "savolmatni",
    "question",
    "questiontext",
    "matn",
    "text",
    "вопрос",
    "текствопроса",
  ],
  optionA: ["a", "avariant", "varianta", "optiona", "a)", "javoba", "вариантa", "вариантa)", "а"],
  optionB: ["b", "bvariant", "variantb", "optionb", "b)", "javobb", "вариантb", "б"],
  optionC: ["c", "cvariant", "variantc", "optionc", "c)", "javobc", "вариантc", "в"],
  optionD: ["d", "dvariant", "variantd", "optiond", "d)", "javobd", "вариантd", "г"],
  optionE: ["e", "evariant", "variante", "optione", "e)", "javobe", "вариантe", "д"],
  answer: [
    "javob",
    "to'g'rijavob",
    "togrijavob",
    "answer",
    "correct",
    "correctanswer",
    "kalit",
    "ответ",
    "правильныйответ",
  ],
  type: ["tur", "turi", "savolturi", "type", "тип"],
  subject: ["fan", "subject", "предмет"],
  topic: ["mavzu", "topic", "тема"],
  difficulty: ["qiyinlik", "daraja", "difficulty", "сложность"],
  points: ["ball", "points", "point", "score", "балл", "баллы"],
};

function headerKey(value: string): string {
  return normalizeApostrophes(value)
    .toLowerCase()
    .replace(/[\s_.\-:]/g, "");
}

export function emptyMapping(): ColumnMapping {
  return Object.fromEntries(TABLE_FIELDS.map((f) => [f, null])) as ColumnMapping;
}

/** Sarlavha qatoridan avtomatik xarita. */
export function autoMapColumns(header: readonly string[]): ColumnMapping {
  const keys = header.map(headerKey);
  const mapping = emptyMapping();
  const used = new Set<number>();
  for (const field of TABLE_FIELDS) {
    const idx = keys.findIndex((k, i) => !used.has(i) && ALIASES[field].includes(k));
    if (idx >= 0) {
      mapping[field] = idx;
      used.add(idx);
    }
  }
  return mapping;
}

export function mappingProblems(mapping: ColumnMapping): string[] {
  const problems: string[] = [];
  if (mapping.text === null) problems.push(`"${FIELD_LABELS.text}" ustunini tanlang`);
  if (mapping.optionA === null || mapping.optionB === null)
    problems.push(
      `Kamida "${FIELD_LABELS.optionA}" va "${FIELD_LABELS.optionB}" ustunlarini tanlang`,
    );
  if (mapping.answer === null) problems.push(`"${FIELD_LABELS.answer}" ustunini tanlang`);
  const cols = TABLE_FIELDS.map((f) => mapping[f]).filter((v): v is number => v !== null);
  if (new Set(cols).size !== cols.length) problems.push("Bitta ustun ikki maydonga tanlangan");
  return problems;
}

function cell(row: readonly string[], idx: number | null): string {
  return idx === null ? "" : (row[idx] ?? "").toString().trim();
}

/** Jadval (sarlavha + qatorlar) → savollar. Butunlay bo'sh qatorlar tashlanadi. */
export function parseQuestionTable(
  table: readonly (readonly string[])[],
  mapping: ColumnMapping,
): DraftQuestion[] {
  const headerIndex = table.findIndex((r) => r.some((c) => c.trim() !== ""));
  if (headerIndex === -1) return [];
  const out: DraftQuestion[] = [];

  for (let i = headerIndex + 1; i < table.length; i++) {
    const row = table[i]!;
    if (row.every((c) => !c || !c.toString().trim())) continue;
    const issues: Issue[] = [];
    const rowNo = i + 1;

    const text = cell(row, mapping.text);
    const optionCells = (["optionA", "optionB", "optionC", "optionD", "optionE"] as const).map(
      (f) => cell(row, mapping[f]),
    );
    // Oxirgi bo'sh variantlar tashlanadi; o'rtadagi bo'sh — xato (validatsiyada "bo'sh variant")
    let last = optionCells.length - 1;
    while (last >= 0 && !optionCells[last]) last--;
    let options = optionCells.slice(0, last + 1);

    const typeRaw = normalizeApostrophes(cell(row, mapping.type)).toLowerCase();
    let type: DraftQuestion["type"] = "mcq";
    if (
      [
        "true_false",
        "tf",
        "t/f",
        "truefalse",
        "to'g'ri/noto'g'ri",
        "togri/notogri",
        "ha/yo'q",
      ].includes(typeRaw)
    ) {
      type = "true_false";
      if (options.length === 0) options = [...TRUE_FALSE_OPTIONS];
    } else if (
      typeRaw &&
      !["mcq", "test", "multiple", "multiple choice", "bir javobli", "variantli"].includes(typeRaw)
    ) {
      issues.push({
        level: "warning",
        code: "BAD_TYPE",
        message: `Savol turi tushunilmadi: "${typeRaw}" — test (MCQ) deb olindi`,
      });
    }
    if (type === "mcq" && isTrueFalsePair(options)) type = "true_false";
    const answerRaw = cell(row, mapping.answer);
    if (type === "mcq" && options.length === 0 && answerRaw) {
      const tf = resolveAnswer(answerRaw, TRUE_FALSE_OPTIONS);
      if (tf !== null && !/^[A-Ea-e1-5]$/.test(answerRaw)) {
        type = "true_false";
        options = [...TRUE_FALSE_OPTIONS];
      }
    }

    const correct = answerRaw ? resolveAnswer(answerRaw, options) : null;
    if (answerRaw && correct === null) {
      issues.push({
        level: "error",
        code: /^[A-Ea-e]$/.test(answerRaw) ? "ANSWER_OUT_OF_RANGE" : "NO_ANSWER",
        message: /^[A-Ea-e]$/.test(answerRaw)
          ? `To'g'ri javob (${answerRaw.toUpperCase()}) variantlar orasida yo'q`
          : `To'g'ri javob aniqlanmadi: "${answerRaw}"`,
      });
    }

    const difficultyRaw = cell(row, mapping.difficulty);
    const difficulty = difficultyRaw ? parseDifficulty(difficultyRaw) : null;
    if (difficultyRaw && !difficulty) {
      issues.push({
        level: "warning",
        code: "BAD_DIFFICULTY",
        message: `Qiyinlik tushunilmadi: "${difficultyRaw}" — standart qiymat olinadi`,
      });
    }
    const pointsRaw = cell(row, mapping.points);
    const points = pointsRaw ? parsePoints(pointsRaw) : null;
    if (pointsRaw && points === null) {
      issues.push({
        level: "warning",
        code: "BAD_POINTS",
        message: `Ball noto'g'ri: "${pointsRaw}" — standart qiymat olinadi`,
      });
    }

    out.push({
      number: null,
      source: `${rowNo}-qator`,
      text,
      type,
      options,
      correct,
      subject: cell(row, mapping.subject) || null,
      topic: cell(row, mapping.topic) || null,
      difficulty,
      points,
      parseIssues: issues,
    });
  }
  return out;
}
