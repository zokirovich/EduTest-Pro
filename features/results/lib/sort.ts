import type { ResultSort } from "../schemas";

/** Ustun bo'yicha saralash havolasi: o'sha ustun bo'lsa — yo'nalish almashadi, aks holda standart. */
export function sortHref(
  base: Record<string, string | undefined>,
  column: ResultSort,
  current: { sort: ResultSort; dir: "asc" | "desc" },
): string {
  const textual = column === "student" || column === "class" || column === "exam";
  const dir =
    current.sort === column ? (current.dir === "asc" ? "desc" : "asc") : textual ? "asc" : "desc";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...base, sort: column, dir, page: undefined }))
    if (v) sp.set(k, v);
  return `/teacher/results?${sp.toString()}`;
}
