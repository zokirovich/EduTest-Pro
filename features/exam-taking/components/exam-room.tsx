"use client";

import {
  ChevronLeft,
  ChevronRight,
  LayoutList,
  ShieldAlert,
  Square,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useHydrated } from "@/lib/use-hydrated";

import { keyToAction } from "../lib/keyboard";
import { countUnanswered, stepIndex } from "../lib/nav";
import type { AttemptState } from "../schemas";
import { ExamTimer } from "./exam-timer";
import { QuestionCard } from "./question-card";
import { QuestionNav } from "./question-nav";
import { SubmitDialog } from "./submit-dialog";
import { SyncIndicator } from "./sync-indicator";
import { useExamSync, type CloseReason } from "./use-exam-sync";

const m = messages.examRoom;

type Mode = "single" | "list";
type UiState = { index: number; mode: Mode; flags: string[] };

function loadUi(attemptId: string): UiState | null {
  try {
    const raw = localStorage.getItem(`edutest:exam-ui:${attemptId}`);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<UiState>;
    return {
      index: typeof v.index === "number" ? v.index : 0,
      mode: v.mode === "list" ? "list" : "single",
      flags: Array.isArray(v.flags)
        ? v.flags.filter((x): x is string => typeof x === "string")
        : [],
    };
  } catch {
    return null;
  }
}

function saveUi(attemptId: string, ui: UiState) {
  try {
    localStorage.setItem(`edutest:exam-ui:${attemptId}`, JSON.stringify(ui));
  } catch {
    /* saqlash cheklangan — UI holati faqat shu sahifada qoladi */
  }
}

/**
 * O'quvchi imtihon oynasi: chalg'ituvchi menyusiz, katta teginish maydonlari, klaviatura bilan.
 * Javoblar darhol (optimistik) ko'rinadi va navbat orqali serverga yuboriladi; vaqt va yakuniy
 * qaror — faqat serverda.
 */
export function ExamRoom({ initial }: { initial: AttemptState }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const questions = initial.questions;
  const total = questions.length;

  const [closed, setClosed] = useState<CloseReason | null>(null);
  const [ui, setUi] = useState<UiState>({ index: 0, mode: "single", flags: [] });
  const [uiLoaded, setUiLoaded] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");

  const onClosed = useCallback(
    (reason: CloseReason) => {
      setClosed(reason);
      setDialogOpen(false);
      // Server sahifasi urinishni "topshirilgan" deb ko'rsatadi (natija qoidasi bilan)
      router.refresh();
    },
    [router],
  );
  const sync = useExamSync(initial, onClosed);

  // UI holati (joriy savol, rejim, belgilar) sahifa yangilansa ham saqlanadi
  useEffect(() => {
    const saved = loadUi(initial.attemptId);
    if (saved)
      setUi({ ...saved, index: Math.min(Math.max(0, saved.index), Math.max(0, total - 1)) });
    setUiLoaded(true);
  }, [initial.attemptId, total]);
  useEffect(() => {
    if (uiLoaded) saveUi(initial.attemptId, ui);
  }, [initial.attemptId, ui, uiLoaded]);

  const flags = useMemo(() => new Set(ui.flags), [ui.flags]);
  const answered = useMemo(
    () =>
      new Set(
        Object.entries(sync.answers)
          .filter(([, v]) => v)
          .map(([k]) => k),
      ),
    [sync.answers],
  );
  const current = questions[ui.index];
  const { setActiveQuestion } = sync;
  useEffect(() => {
    setActiveQuestion(current?.id ?? null);
  }, [current?.id, setActiveQuestion]);
  const disabled = !hydrated || !sync.ready || closed !== null || submitting;

  const goTo = useCallback(
    (index: number) => {
      const next = stepIndex(index, 0, total);
      setUi((u) => ({ ...u, index: next }));
      if (ui.mode === "list") {
        document
          .getElementById(`question-${next + 1}`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [total, ui.mode],
  );

  const toggleFlag = useCallback((id: string) => {
    setUi((u) => ({
      ...u,
      flags: u.flags.includes(id) ? u.flags.filter((f) => f !== id) : [...u.flags, id],
    }));
  }, []);

  // Klaviatura: 1–4 / A–D, ← / →
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (disabled || dialogOpen || !current) return;
      const target = e.target as HTMLElement | null;
      const isRadio = target instanceof HTMLInputElement && target.type === "radio";
      const action = keyToAction(
        {
          key: e.key,
          ctrlKey: e.ctrlKey,
          altKey: e.altKey,
          metaKey: e.metaKey,
          repeat: e.repeat,
          targetTag: isRadio ? null : (target?.tagName ?? null),
          targetEditable: target?.isContentEditable ?? false,
        },
        current.options.length,
      );
      if (!action) return;
      e.preventDefault();
      if (action.type === "select") sync.select(current.id, current.options[action.index]!.id);
      else goTo(stepIndex(ui.index, action.type === "next" ? 1 : -1, total));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, dialogOpen, disabled, goTo, sync, total, ui.index]);

  // Anti-cheat (o'qituvchi yoqqan bo'lsa): oyna/tabdan chiqish — har chiqishda bir marta qayd
  const { recordFocusLost } = sync;
  useEffect(() => {
    if (!initial.antiCheat || closed) return;
    let away = false;
    const leave = () => {
      if (away) return;
      away = true;
      recordFocusLost();
    };
    const back = () => {
      away = false;
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? leave() : back());
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
    };
  }, [closed, initial.antiCheat, recordFocusLost]);

  const { drain, beatNow } = sync;
  const onExpire = useCallback(() => {
    // Vaqt tugadi: navbatni oxirgi marta yuborishga urinamiz, so'ng topshirish (server baribir yopadi)
    setClosed("time_up");
    setDialogOpen(false);
    void (async () => {
      await drain(5_000);
      await beatNow();
      await fetch(`/api/attempts/${initial.attemptId}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).catch(() => null);
      router.refresh();
    })();
  }, [beatNow, drain, initial.attemptId, router]);

  const submit = useCallback(async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      // Navbat bo'shatilmaguncha topshirilmaydi: aks holda oxirgi javoblar yo'qolardi
      if (!(await drain())) {
        setSubmitError(t("examRoom.pendingBlock", { n: Math.max(1, sync.queueSize) }));
        return;
      }
      await beatNow();
      const res = await fetch(`/api/attempts/${initial.attemptId}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).catch(() => null);
      if (!res || !res.ok) {
        setSubmitError(m.errors.submitFailed);
        return;
      }
      setClosed("closed");
      setDialogOpen(false);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }, [beatNow, drain, initial.attemptId, router, sync.queueSize]);

  const onAnnounce = useCallback((text: string) => setAnnounce(text), []);

  const renderCard = (q: (typeof questions)[number], i: number, focusable: boolean) => (
    <QuestionCard
      key={q.id}
      question={q}
      total={total}
      selected={sync.answers[q.id]}
      pending={sync.pending.has(q.id)}
      flagged={flags.has(q.id)}
      current={i === ui.index}
      disabled={disabled}
      onSelect={(optionId) => sync.select(q.id, optionId)}
      onToggleFlag={() => toggleFlag(q.id)}
      onFocusQuestion={
        focusable ? () => setUi((u) => (u.index === i ? u : { ...u, index: i })) : undefined
      }
    />
  );

  return (
    <div
      className="bg-background min-h-dvh"
      data-testid="exam-room"
      data-ready={hydrated && sync.ready && uiLoaded ? "true" : "false"}
      data-attempt-id={initial.attemptId}
    >
      <header className="bg-card/95 sticky top-0 z-20 border-b backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold sm:text-lg" data-testid="exam-title">
              {initial.examTitle}
            </h1>
            <p className="text-muted-foreground truncate text-sm" data-testid="exam-student">
              {m.student}: {initial.studentName}
            </p>
          </div>
          <SyncIndicator state={sync.syncState} queueSize={sync.queueSize} />
          {hydrated ? (
            <ExamTimer
              deadlineAt={sync.deadlineAt}
              offsetMs={sync.offsetMs}
              onExpire={onExpire}
              onAnnounce={onAnnounce}
            />
          ) : (
            <div className="border-border rounded-lg border px-3 py-2 font-mono text-lg">--:--</div>
          )}
          <Button
            type="button"
            className="h-11 px-5"
            onClick={() => {
              setSubmitError(null);
              setDialogOpen(true);
            }}
            disabled={disabled}
            data-testid="exam-finish"
          >
            {m.finish}
          </Button>
        </div>
      </header>

      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 pt-4 empty:hidden">
        {closed === "time_up" ? (
          <Alert variant="warning" data-testid="exam-time-up">
            <strong>{m.timeUp}.</strong> {m.timeUpText}
          </Alert>
        ) : null}
        {sync.conflict ? (
          <Alert variant="warning" className="flex gap-2" data-testid="exam-conflict">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{m.conflict}</span>
          </Alert>
        ) : null}
        {sync.syncState === "offline" ? (
          <Alert variant="warning" className="flex gap-2" data-testid="exam-offline">
            <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{m.offlineHint}</span>
          </Alert>
        ) : null}
        {!sync.persistent ? <Alert variant="warning">{m.memoryOnly}</Alert> : null}
        {initial.antiCheat ? (
          <p
            className="text-muted-foreground flex items-center gap-2 text-sm"
            data-testid="anti-cheat-notice"
          >
            <ShieldAlert className="size-4 shrink-0" aria-hidden />
            {m.antiCheatNotice}
          </p>
        ) : null}
      </div>

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <section className="flex min-w-0 flex-col gap-4" aria-label={m.navTitle}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="bg-muted inline-flex rounded-lg p-1"
              role="group"
              aria-label={m.modeSingle}
            >
              <Button
                type="button"
                variant={ui.mode === "single" ? "default" : "ghost"}
                className="h-10"
                aria-pressed={ui.mode === "single"}
                onClick={() => setUi((u) => ({ ...u, mode: "single" }))}
                data-testid="mode-single"
              >
                <Square aria-hidden />
                {m.modeSingle}
              </Button>
              <Button
                type="button"
                variant={ui.mode === "list" ? "default" : "ghost"}
                className="h-10"
                aria-pressed={ui.mode === "list"}
                onClick={() => setUi((u) => ({ ...u, mode: "list" }))}
                data-testid="mode-list"
              >
                <LayoutList aria-hidden />
                {m.modeList}
              </Button>
            </div>
            <p className="text-muted-foreground hidden text-xs md:block">{m.keyboardHint}</p>
          </div>

          {ui.mode === "single" && current ? (
            <>
              {renderCard(current, ui.index, false)}
              <div className="flex items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 min-w-28"
                  onClick={() => goTo(ui.index - 1)}
                  disabled={ui.index === 0}
                  data-testid="question-prev"
                >
                  <ChevronLeft aria-hidden />
                  {m.prev}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 min-w-28"
                  onClick={() => goTo(ui.index + 1)}
                  disabled={ui.index >= total - 1}
                  data-testid="question-next"
                >
                  {m.next}
                  <ChevronRight aria-hidden />
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-4" data-testid="question-list">
              {questions.map((q, i) => renderCard(q, i, true))}
            </div>
          )}
        </section>

        <aside className={cn("lg:sticky lg:top-24 lg:self-start", "bg-card rounded-xl border p-4")}>
          <QuestionNav
            questions={questions}
            currentIndex={ui.index}
            answered={answered}
            flagged={flags}
            onJump={goTo}
          />
        </aside>
      </main>

      <SubmitDialog
        open={dialogOpen}
        unanswered={countUnanswered(
          questions.map((q) => q.id),
          answered,
        )}
        flagged={flags.size}
        submitting={submitting}
        error={submitError}
        onCancel={() => setDialogOpen(false)}
        onConfirm={() => void submit()}
      />
      <div aria-live="assertive" className="sr-only">
        {announce}
      </div>
    </div>
  );
}
