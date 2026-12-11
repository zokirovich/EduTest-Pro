import { requireUser } from "@/lib/auth/guard";

/**
 * Imtihon oynasi qobig'i: menyu, sidebar va boshqa havolalarsiz (chalg'itmaydi).
 * Faqat o'quvchi; middleware ham /exam ni himoyalaydi, bu — ikkinchi qatlam.
 */
export default async function ExamLayout({ children }: { children: React.ReactNode }) {
  await requireUser(["student"]);
  return children;
}
