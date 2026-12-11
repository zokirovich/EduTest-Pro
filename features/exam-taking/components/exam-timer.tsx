"use client";

import { Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { crossedAnnouncement, formatRemaining, remainingMs } from "../lib/clock";

const m = messages.examRoom;

/**
 * Qolgan vaqt — server deadline'i va server bilan sinxronlangan offset bo'yicha. Tugaganda
 * `onExpire` bir marta chaqiriladi (urinishni baribir server yopadi).
 */
export function ExamTimer({
  deadlineAt,
  offsetMs,
  onExpire,
  onAnnounce,
}: {
  deadlineAt: string;
  offsetMs: number;
  onExpire: () => void;
  onAnnounce: (text: string) => void;
}) {
  const [left, setLeft] = useState<number | null>(null);
  const prevRef = useRef<number | null>(null);
  const firedRef = useRef(false);

  useEffect(() => {
    const tick = () => {
      const ms = remainingMs(deadlineAt, Date.now(), offsetMs);
      setLeft(ms);
      if (prevRef.current !== null) {
        const crossed = crossedAnnouncement(prevRef.current, ms);
        if (crossed) onAnnounce(t("examRoom.announceMinutes", { n: crossed }));
      }
      prevRef.current = ms;
      if (ms <= 0 && !firedRef.current) {
        firedRef.current = true;
        onExpire();
      }
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [deadlineAt, offsetMs, onExpire, onAnnounce]);

  const low = left !== null && left <= 5 * 60_000;
  return (
    <div
      role="timer"
      aria-label={m.timeLeft}
      data-testid="exam-timer"
      data-remaining-ms={left ?? ""}
      className={cn(
        "flex items-center gap-2 rounded-lg border px-3 py-2 font-mono text-lg font-semibold tabular-nums",
        low
          ? "border-destructive/40 bg-destructive-soft text-destructive"
          : "border-border bg-card",
      )}
    >
      <Clock className="size-5" aria-hidden />
      <span>{left === null ? "--:--" : formatRemaining(left)}</span>
    </div>
  );
}
