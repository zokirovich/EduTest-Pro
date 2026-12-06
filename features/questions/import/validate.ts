import { questionTextHash } from "./hash";
import {
  MAX_OPTION_TEXT,
  MAX_OPTIONS,
  MAX_QUESTION_TEXT,
  MIN_OPTIONS,
  OPTION_LETTERS,
  type DraftQuestion,
  type ImportDefaults,
  type Issue,
  type QuestionPayload,
  type Severity,
  type ValidatedItem,
} from "./types";

function severityOf(issues: readonly Issue[]): Severity {
  if (issues.some((i) => i.level === "error")) return "error";
  if (issues.length > 0) return "warning";
  return "ok";
}

/** Bitta savolning tuzilmasini tekshiradi (takrorlanish tekshiruvisiz). */
export function checkPayload(p: QuestionPayload): Issue[] {
  const issues: Issue[] = [];
  if (!p.text.trim())
    issues.push({ level: "error", code: "EMPTY_TEXT", message: "Savol matni bo'sh" });
  else if (p.text.length > MAX_QUESTION_TEXT)
    issues.push({
      level: "error",
      code: "TEXT_TOO_LONG",
      message: `Savol matni ${MAX_QUESTION_TEXT} belgidan uzun`,
    });

  if (p.options.length < MIN_OPTIONS) {
    issues.push({
      level: "error",
      code: "TOO_FEW_OPTIONS",
      message:
        p.options.length === 0
          ? "Variantlar topilmadi (kamida 2 ta kerak)"
          : `Variant yetishmaydi: ${p.options.length} ta (kamida ${MIN_OPTIONS} ta kerak)`,
    });
  } else if (p.options.length > MAX_OPTIONS) {
    issues.push({
      level: "error",
      code: "TOO_MANY_OPTIONS",
      message: `Variantlar juda ko'p: ${p.options.length} ta (ko'pi bilan ${MAX_OPTIONS} ta)`,
    });
  }
  if (p.type === "true_false" && p.options.length !== 2) {
    issues.push({
      level: "error",
      code: "BAD_TYPE",
      message: "To'g'ri/Noto'g'ri savolda aynan 2 ta variant bo'ladi",
    });
  }

  p.options.forEach((o, i) => {
    const letter = OPTION_LETTERS[i] ?? String(i + 1);
    if (!o.trim())
      issues.push({ level: "error", code: "EMPTY_OPTION", message: `${letter} varianti bo'sh` });
    else if (o.length > MAX_OPTION_TEXT)
      issues.push({
        level: "error",
        code: "OPTION_TOO_LONG",
        message: `${letter} varianti ${MAX_OPTION_TEXT} belgidan uzun`,
      });
  });

  const seen = new Map<string, number>();
  p.options.forEach((o, i) => {
    const key = o.trim().toLowerCase();
    if (!key) return;
    const prev = seen.get(key);
    if (prev !== undefined) {
      issues.push({
        level: "warning",
        code: "DUPLICATE_OPTION",
        message: `${OPTION_LETTERS[prev]} va ${OPTION_LETTERS[i]} variantlari bir xil`,
      });
    } else seen.set(key, i);
  });

  if (p.correct === null) {
    issues.push({ level: "error", code: "NO_ANSWER", message: "To'g'ri javob topilmadi" });
  } else if (p.correct < 0 || p.correct >= p.options.length) {
    issues.push({
      level: "error",
      code: "ANSWER_OUT_OF_RANGE",
      message: `To'g'ri javob (${OPTION_LETTERS[p.correct] ?? p.correct + 1}) variantlar orasida yo'q`,
    });
  }
  return issues;
}

/** Fayldagi savol + standart qiymatlar → bazaga yoziladigan ko'rinish. */
export function toPayload(d: DraftQuestion, defaults: ImportDefaults): QuestionPayload {
  return {
    text: d.text.trim(),
    type: d.type,
    options: d.options.map((o) => o.trim()),
    correct: d.correct,
    subject: d.subject?.trim() || defaults.subject,
    topic: d.topic?.trim() || defaults.topic,
    difficulty: d.difficulty ?? defaults.difficulty,
    points: d.points ?? defaults.points,
  };
}

/**
 * Barcha savollarni tekshiradi:
 *  - tuzilma (matn, 2–5 variant, to'g'ri javob);
 *  - fayl ichida takroriy savol (matn hash'i bo'yicha; birinchisi qoladi, keyingilari — xato);
 *  - bankda allaqachon bor savol (existingHashes);
 *  - raqamlar ketma-ketligi (1, 2, 4 → "3 tushib qolgan" ogohlantirishi).
 */
export function validateDrafts(
  drafts: readonly DraftQuestion[],
  ctx: { defaults: ImportDefaults; existingHashes: ReadonlySet<string> },
): ValidatedItem[] {
  const firstByHash = new Map<string, string>();
  let prevNumber: number | null = null;

  return drafts.map((d, i) => {
    const payload = toPayload(d, ctx.defaults);
    const hash = questionTextHash(payload.text);
    const issues: Issue[] = [...d.parseIssues, ...checkPayload(payload)];

    // Parser "bir nechta javob"/"mos emas" dedi — "javob topilmadi" takrorlanmasin
    if (
      issues.some((x) =>
        ["MULTIPLE_ANSWERS", "ANSWER_CONFLICT", "ANSWER_OUT_OF_RANGE"].includes(x.code),
      )
    ) {
      const idx = issues.findIndex(
        (x) => x.code === "NO_ANSWER" && x.message === "To'g'ri javob topilmadi",
      );
      if (idx >= 0) issues.splice(idx, 1);
    }

    if (payload.text) {
      const first = firstByHash.get(hash);
      if (first) {
        issues.push({
          level: "error",
          code: "DUPLICATE_IN_FILE",
          message: `Takroriy savol: ${first} bilan bir xil`,
        });
      } else {
        firstByHash.set(hash, d.source);
        if (ctx.existingHashes.has(hash)) {
          issues.push({
            level: "error",
            code: "DUPLICATE_IN_BANK",
            message: "Takroriy savol: bankda allaqachon bor",
          });
        }
      }
    }

    if (d.number !== null && prevNumber !== null && d.number !== prevNumber + 1) {
      issues.push({
        level: "warning",
        code: "NUMBER_GAP",
        message:
          d.number > prevNumber + 1
            ? `Savol raqami ketma-ket emas: ${prevNumber}-savoldan keyin ${d.number}-savol`
            : `Savol raqami takrorlangan yoki kamaygan: ${prevNumber} → ${d.number}`,
      });
    }
    if (d.number !== null) prevNumber = d.number;

    return { rowNo: i + 1, source: d.source, payload, hash, severity: severityOf(issues), issues };
  });
}

export { severityOf };

/** Bazadagi import qatori (takrorlarni qayta hisoblash uchun). */
export type StoredItem = {
  id: string;
  rowNo: number;
  source: string;
  hash: string;
  issues: Issue[];
  /** Chiqarib tashlangan qatorlar takror hisobiga kirmaydi. */
  active: boolean;
};

const DUP_CODES = new Set(["DUPLICATE_IN_FILE", "DUPLICATE_IN_BANK"]);

/**
 * Bir qator tahrirlangach yoki chiqarib tashlangach — barcha faol qatorlar uchun takror xatolari
 * qaytadan hisoblanadi (qator tartibida birinchisi qoladi). Faqat o'zgargan qatorlar qaytariladi.
 */
export function refreshDuplicates(
  items: readonly StoredItem[],
  existingHashes: ReadonlySet<string>,
): Map<string, { issues: Issue[]; severity: Severity }> {
  const changed = new Map<string, { issues: Issue[]; severity: Severity }>();
  const firstByHash = new Map<string, string>();
  for (const it of [...items].sort((a, b) => a.rowNo - b.rowNo)) {
    const base = it.issues.filter((i) => !DUP_CODES.has(i.code));
    const next = [...base];
    if (it.active && it.hash) {
      const first = firstByHash.get(it.hash);
      if (first) {
        next.push({
          level: "error",
          code: "DUPLICATE_IN_FILE",
          message: `Takroriy savol: ${first} bilan bir xil`,
        });
      } else {
        firstByHash.set(it.hash, it.source);
        if (existingHashes.has(it.hash)) {
          next.push({
            level: "error",
            code: "DUPLICATE_IN_BANK",
            message: "Takroriy savol: bankda allaqachon bor",
          });
        }
      }
    }
    if (JSON.stringify(next) !== JSON.stringify(it.issues)) {
      changed.set(it.id, { issues: next, severity: severityOf(next) });
    }
  }
  return changed;
}
