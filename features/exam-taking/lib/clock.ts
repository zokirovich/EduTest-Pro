/**
 * Server vaqti bilan sinxronlash. Deadline faqat serverda; mijoz faqat qolgan vaqtni KO'RSATADI.
 *
 * offset = serverNow − (yuborilgan + qabul qilingan) / 2  (NTP'ning soddalashtirilgan usuli):
 * so'rov yo'lining yarmi bilan tuzatiladi, shuning uchun telefon soati noto'g'ri bo'lsa ham
 * taymer server vaqtini ko'rsatadi.
 */
export function computeClockOffset(
  sentAtMs: number,
  receivedAtMs: number,
  serverNowIso: string,
): number {
  const server = Date.parse(serverNowIso);
  if (!Number.isFinite(server)) return 0;
  return Math.round(server - (sentAtMs + receivedAtMs) / 2);
}

/** Bir nechta o'lchovdan eng qisqa yo'l (eng aniq) bo'yicha offset tanlanadi. */
export type ClockSample = { offset: number; rtt: number };
export function bestOffset(samples: readonly ClockSample[]): number {
  if (samples.length === 0) return 0;
  return [...samples].sort((a, b) => a.rtt - b.rtt)[0]!.offset;
}

export function remainingMs(deadlineIso: string, clientNowMs: number, offsetMs: number): number {
  const deadline = Date.parse(deadlineIso);
  if (!Number.isFinite(deadline)) return 0;
  return Math.max(0, deadline - (clientNowMs + offsetMs));
}

/** 65 000 → "01:05"; 3 723 000 → "1:02:03". Yuqoriga yaxlitlanadi: 0,4 s qolsa ham "00:01". */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Ekran o'quvchisi uchun bir martalik e'lon qilinadigan chegaralar (daqiqa). */
export const ANNOUNCE_MINUTES = [10, 5, 1] as const;
export function crossedAnnouncement(prevMs: number, nextMs: number): number | null {
  for (const m of ANNOUNCE_MINUTES) {
    const t = m * 60_000;
    if (prevMs > t && nextMs <= t) return m;
  }
  return null;
}
