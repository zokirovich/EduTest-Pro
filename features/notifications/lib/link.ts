/** Faqat ilova ichidagi nisbiy yo'l (ochiq redirect bo'lmasin). */
export function safeLink(link: string | null): string | null {
  if (!link) return null;
  return /^\/(?!\/)[A-Za-z0-9/_?=&-]*$/.test(link) ? link : null;
}
