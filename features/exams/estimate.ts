/**
 * Takrorlanish bahosi: o'quvchilar × savollar soni bank hajmidan oshsa, savollar o'quvchilar
 * orasida takrorlanishi muqarrar. Generator teng taqsimlagani uchun har savol taxminan bir xil
 * marta tushadi; ikki o'quvchining umumiy savollari soni taxminan N² / B (gipergeometrik o'rtacha).
 */

export type RepetitionLevel = "none" | "low" | "medium" | "high";

export type RepetitionEstimate = {
  students: number;
  perStudent: number;
  bankSize: number;
  picks: number;
  /** Har savol o'rtacha necha o'quvchiga tushadi. */
  avgUses: number;
  /** Ikki o'quvchining variantlari o'rtacha nechta savolda mos keladi. */
  overlap: number;
  overlapPercent: number;
  level: RepetitionLevel;
};

export function repetitionEstimate(input: {
  students: number;
  perStudent: number;
  bankSize: number;
}): RepetitionEstimate | null {
  const { students, perStudent, bankSize } = input;
  if (!Number.isFinite(students) || !Number.isFinite(perStudent) || !Number.isFinite(bankSize))
    return null;
  if (students < 1 || perStudent < 1 || bankSize < 1 || perStudent > bankSize) return null;

  const picks = students * perStudent;
  const avgUses = picks / bankSize;
  if (picks <= bankSize || students === 1) {
    // Teng taqsimot: birinchi urinishda har o'quvchiga hali hech kimga tushmagan savollar beriladi.
    return {
      students,
      perStudent,
      bankSize,
      picks,
      avgUses,
      overlap: 0,
      overlapPercent: 0,
      level: "none",
    };
  }
  const overlap = Math.min(perStudent, (perStudent * perStudent) / bankSize);
  const overlapPercent = (overlap / perStudent) * 100;
  const level: RepetitionLevel =
    overlapPercent < 15 ? "low" : overlapPercent < 40 ? "medium" : "high";
  return { students, perStudent, bankSize, picks, avgUses, overlap, overlapPercent, level };
}
