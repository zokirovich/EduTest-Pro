/** Import va qo'lda kiritish uchun umumiy turlar (server va mijozda ishlatiladi). */

export const QUESTION_TYPES = ["mcq", "true_false"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const OPTION_LETTERS = ["A", "B", "C", "D", "E"] as const;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 5;
export const MAX_QUESTION_TEXT = 5000;
export const MAX_OPTION_TEXT = 2000;
export const MAX_POINTS = 100;

/** To'g'ri/Noto'g'ri savolning standart variantlari. */
export const TRUE_FALSE_OPTIONS = ["To'g'ri", "Noto'g'ri"] as const;

/** Fayldan ajratilgan (hali tekshirilmagan) savol. */
export type DraftQuestion = {
  /** Fayldagi savol raqami (1., 2) ...) — bo'lmasa null. */
  number: number | null;
  /** Foydalanuvchiga ko'rsatiladigan joy: "12-savol" yoki "5-qator". */
  source: string;
  text: string;
  type: QuestionType;
  options: string[];
  /** To'g'ri variant indeksi (0 dan). Topilmasa null. */
  correct: number | null;
  subject: string | null;
  topic: string | null;
  difficulty: Difficulty | null;
  points: number | null;
  /** Parser vaqtida aniqlangan muammolar (validatsiyaga qo'shiladi). */
  parseIssues: Issue[];
};

export type IssueCode =
  | "EMPTY_TEXT"
  | "TEXT_TOO_LONG"
  | "TOO_FEW_OPTIONS"
  | "TOO_MANY_OPTIONS"
  | "EMPTY_OPTION"
  | "OPTION_TOO_LONG"
  | "DUPLICATE_OPTION"
  | "LETTER_GAP"
  | "NO_ANSWER"
  | "ANSWER_OUT_OF_RANGE"
  | "MULTIPLE_ANSWERS"
  | "ANSWER_CONFLICT"
  | "DUPLICATE_IN_FILE"
  | "DUPLICATE_IN_BANK"
  | "NUMBER_GAP"
  | "BAD_DIFFICULTY"
  | "BAD_POINTS"
  | "BAD_TYPE";

export type Issue = { level: "error" | "warning"; code: IssueCode; message: string };

export type Severity = "ok" | "warning" | "error";

/** Import oynasida bir marta belgilanadigan standart qiymatlar. */
export type ImportDefaults = {
  subject: string | null;
  topic: string | null;
  difficulty: Difficulty;
  points: number;
};

/** Tekshirilgan, bazaga yozishga tayyor savol (import_job_items.payload). */
export type QuestionPayload = {
  text: string;
  type: QuestionType;
  options: string[];
  correct: number | null;
  subject: string | null;
  topic: string | null;
  difficulty: Difficulty;
  points: number;
};

export type ValidatedItem = {
  rowNo: number;
  source: string;
  payload: QuestionPayload;
  hash: string;
  severity: Severity;
  issues: Issue[];
};
