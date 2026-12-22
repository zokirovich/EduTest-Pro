"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { bestOffset, computeClockOffset, type ClockSample } from "../lib/clock";
import { createDwellTracker, parseStoredDwell, type DwellTracker } from "../lib/dwell";
import {
  answerKey,
  backoffMs,
  classifyResponse,
  createSeqGenerator,
  eventKey,
  orderForSync,
  type QueueItem,
} from "../lib/queue";
import { getQueueStore, type QueueStore } from "../lib/queue-store";
import type { AttemptState } from "../schemas";

export type SyncState = "saved" | "syncing" | "offline";
export type CloseReason = "time_up" | "closed";

const HEARTBEAT_MS = 25_000;
const REQUEST_TIMEOUT_MS = 15_000;

function randomId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** POST JSON; javob kelmasa (offline, uzilish, vaqt tugashi) — status null. */
async function postJson(
  url: string,
  body: unknown,
): Promise<{ status: number | null; json: unknown }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
      signal: ctrl.signal,
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    return { status: res.status, json };
  } catch {
    return { status: null, json: null };
  } finally {
    clearTimeout(timer);
  }
}

function sessionIdFor(attemptId: string): string {
  const key = `edutest:exam-session:${attemptId}`;
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const id = randomId();
    sessionStorage.setItem(key, id);
    return id;
  } catch {
    return randomId();
  }
}

/**
 * Imtihon oynasining tarmoq qismi:
 *  - javob: optimistik UI → IndexedDB navbati → server (client_seq + idempotency kaliti);
 *  - navbat tartib bilan yuboriladi, uzilishda 1→2→4…15 s kutib qayta uriniladi, internet qaytsa darhol;
 *  - heartbeat (25 s): server vaqti (clock offset), deadline, ikki qurilma belgisi;
 *  - server "vaqt tugadi / yopilgan" desa — `onClosed`.
 */
export function useExamSync(initial: AttemptState, onClosed: (reason: CloseReason) => void) {
  const attemptId = initial.attemptId;
  const base = `/api/attempts/${attemptId}`;

  const serverAnswers = useMemo(() => {
    const map = new Map<string, { optionId: string | null; clientSeq: number }>();
    for (const a of initial.answers)
      map.set(a.attemptQuestionId, { optionId: a.optionId, clientSeq: a.clientSeq });
    return map;
  }, [initial.answers]);

  const [answers, setAnswers] = useState<Record<string, string | null>>(() => {
    const out: Record<string, string | null> = {};
    for (const [id, a] of serverAnswers) out[id] = a.optionId;
    return out;
  });
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [queueSize, setQueueSize] = useState(0);
  const [networkDown, setNetworkDown] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(false);
  const [persistent, setPersistent] = useState(true);
  const [offsetMs, setOffsetMs] = useState(() => Date.parse(initial.serverNow) - Date.now());
  const [deadlineAt, setDeadlineAt] = useState(initial.deadlineAt);
  const [conflict, setConflict] = useState(false);
  const [ready, setReady] = useState(false);

  const storeRef = useRef<QueueStore | null>(null);
  const flushingRef = useRef(false);
  const failuresRef = useRef(0);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closedRef = useRef(false);
  const samplesRef = useRef<ClockSample[]>([]);
  const seqRef = useRef(createSeqGenerator());
  const dwellRef = useRef<DwellTracker | null>(null);
  const activeQuestionRef = useRef<string | null>(null);
  const beatRef = useRef<() => Promise<void>>(async () => undefined);
  const onClosedRef = useRef(onClosed);
  useEffect(() => {
    onClosedRef.current = onClosed;
  }, [onClosed]);

  const close = useCallback((reason: CloseReason) => {
    if (closedRef.current) return;
    closedRef.current = true;
    onClosedRef.current(reason);
  }, []);

  const refreshQueueSize = useCallback(async () => {
    const store = storeRef.current;
    if (!store) return;
    setQueueSize((await store.list(attemptId)).length);
  }, [attemptId]);

  const flush = useCallback(async (): Promise<boolean> => {
    const store = storeRef.current;
    if (!store || flushingRef.current || closedRef.current) {
      return store ? (await store.list(attemptId)).length === 0 : false;
    }
    flushingRef.current = true;
    if (retryRef.current) {
      clearTimeout(retryRef.current);
      retryRef.current = null;
    }
    try {
      for (;;) {
        const item = orderForSync(await store.list(attemptId), attemptId)[0];
        if (!item) {
          failuresRef.current = 0;
          setNetworkDown(false);
          return true;
        }
        const res =
          item.kind === "answer"
            ? await postJson(`${base}/answers`, {
                attemptQuestionId: item.attemptQuestionId,
                optionId: item.optionId,
                clientSeq: item.clientSeq,
                idempotencyKey: item.idempotencyKey,
              })
            : await postJson(`${base}/events`, {
                idempotencyKey: item.idempotencyKey,
                clientAt: item.clientAt,
              });
        const outcome = classifyResponse(res.status, res.json);

        if (outcome.action === "retry") {
          failuresRef.current += 1;
          setNetworkDown(res.status === null);
          retryRef.current = setTimeout(() => void flush(), backoffMs(failuresRef.current));
          return false;
        }
        if (outcome.action === "closed") {
          close(outcome.reason);
          return false;
        }
        failuresRef.current = 0;
        setNetworkDown(false);
        await store.deleteIfUnchanged(item.key, item.idempotencyKey);
        if (item.kind === "answer") {
          const still = (await store.list(attemptId)).some((i) => i.key === item.key);
          if (!still) {
            setPending((prev) => {
              const next = new Set(prev);
              next.delete(item.attemptQuestionId);
              return next;
            });
            // Server boshqa (yangiroq) tanlovni saqlagan bo'lsa — o'shani ko'rsatamiz
            if (outcome.action === "done" && outcome.serverOptionId !== undefined) {
              setAnswers((prev) => ({
                ...prev,
                [item.attemptQuestionId]: outcome.serverOptionId ?? null,
              }));
            }
          }
        }
      }
    } finally {
      flushingRef.current = false;
      await refreshQueueSize();
    }
  }, [attemptId, base, close, refreshQueueSize]);

  const enqueue = useCallback(
    async (item: QueueItem) => {
      const store = storeRef.current ?? (await getQueueStore());
      storeRef.current = store;
      await store.put(item);
      await refreshQueueSize();
      void flush();
    },
    [flush, refreshQueueSize],
  );

  const select = useCallback(
    (attemptQuestionId: string, optionId: string | null) => {
      if (closedRef.current) return;
      setAnswers((prev) => ({ ...prev, [attemptQuestionId]: optionId }));
      setPending((prev) => new Set(prev).add(attemptQuestionId));
      void enqueue({
        key: answerKey(attemptId, attemptQuestionId),
        kind: "answer",
        attemptId,
        attemptQuestionId,
        optionId,
        clientSeq: seqRef.current(),
        idempotencyKey: randomId(),
      });
    },
    [attemptId, enqueue],
  );

  const recordFocusLost = useCallback(() => {
    if (closedRef.current) return;
    const idempotencyKey = randomId();
    void enqueue({
      key: eventKey(attemptId, idempotencyKey),
      kind: "event",
      attemptId,
      clientSeq: seqRef.current(),
      idempotencyKey,
      clientAt: new Date().toISOString(),
    });
  }, [attemptId, enqueue]);

  // Birinchi yuklash: navbatdagi (hali yuborilmagan) javoblar server holati ustiga qo'yiladi
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const store = await getQueueStore();
      if (cancelled) return;
      storeRef.current = store;
      setPersistent(store.persistent);
      const items = orderForSync(await store.list(attemptId), attemptId);
      const overlay: Record<string, string | null> = {};
      const waiting = new Set<string>();
      for (const item of items) {
        if (item.kind !== "answer") continue;
        const server = serverAnswers.get(item.attemptQuestionId);
        if (server && server.clientSeq >= item.clientSeq) {
          await store.deleteIfUnchanged(item.key, item.idempotencyKey); // allaqachon saqlangan
        } else {
          overlay[item.attemptQuestionId] = item.optionId;
          waiting.add(item.attemptQuestionId);
        }
      }
      if (cancelled) return;
      setAnswers((prev) => ({ ...prev, ...overlay }));
      setPending(waiting);
      setReady(true);
      await refreshQueueSize();
      void flush();
    })();
    return () => {
      cancelled = true;
    };
  }, [attemptId, serverAnswers, flush, refreshQueueSize]);

  // Internet holati
  useEffect(() => {
    const update = () => setBrowserOffline(!navigator.onLine);
    const goOnline = () => {
      update();
      failuresRef.current = 0;
      void flush();
    };
    update();
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", update);
    };
  }, [flush]);

  // Savolga sarflangan vaqt (faqat analitika): oyna yashirin bo'lsa hisoblanmaydi, yangilanishda saqlanadi.
  useEffect(() => {
    const key = `edutest:exam-dwell:${attemptId}`;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(key);
    } catch {
      stored = null;
    }
    const tracker = createDwellTracker(parseStoredDwell(stored));
    tracker.setActive(activeQuestionRef.current);
    tracker.setPaused(document.visibilityState !== "visible");
    dwellRef.current = tracker;
    const onVisibility = () => tracker.setPaused(document.visibilityState !== "visible");
    const persist = () => {
      try {
        window.localStorage.setItem(key, JSON.stringify(tracker.rawMs()));
      } catch {
        /* xotira to'la/yopiq — vaqt faqat shu oynada hisoblanadi */
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", persist);
    return () => {
      persist();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", persist);
      dwellRef.current = null;
    };
  }, [attemptId]);

  const setActiveQuestion = useCallback((attemptQuestionId: string | null) => {
    activeQuestionRef.current = attemptQuestionId;
    dwellRef.current?.setActive(attemptQuestionId);
  }, []);

  // Heartbeat: darhol, keyin har 25 s va oyna qayta ko'ringanda
  useEffect(() => {
    const sessionId = sessionIdFor(attemptId);
    let stopped = false;
    const beat = async () => {
      if (stopped || closedRef.current) return;
      const tracker = dwellRef.current;
      const dwell = tracker ? tracker.seconds() : {};
      if (tracker) {
        try {
          window.localStorage.setItem(
            `edutest:exam-dwell:${attemptId}`,
            JSON.stringify(tracker.rawMs()),
          );
        } catch {
          /* e'tiborsiz */
        }
      }
      const sentAt = Date.now();
      const res = await postJson(
        `${base}/heartbeat`,
        Object.keys(dwell).length > 0 ? { sessionId, dwell } : { sessionId },
      );
      const receivedAt = Date.now();
      const data = (
        res.json as {
          ok?: boolean;
          data?: { status: string; deadlineAt: string; serverNow: string; conflict: boolean };
        }
      )?.data;
      if (res.status !== 200 || !data) {
        if (res.status === null) setNetworkDown(true);
        return;
      }
      setNetworkDown(false);
      samplesRef.current = [
        ...samplesRef.current.slice(-4),
        {
          offset: computeClockOffset(sentAt, receivedAt, data.serverNow),
          rtt: receivedAt - sentAt,
        },
      ];
      setOffsetMs(bestOffset(samplesRef.current));
      setDeadlineAt(data.deadlineAt);
      setConflict(data.conflict);
      if (data.status !== "in_progress") close("closed");
      else void flush();
    };
    beatRef.current = beat;
    void beat();
    const timer = setInterval(() => void beat(), HEARTBEAT_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void beat();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      beatRef.current = async () => undefined;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [attemptId, base, close, flush]);

  useEffect(
    () => () => {
      if (retryRef.current) clearTimeout(retryRef.current);
    },
    [],
  );

  /**
   * Topshirishdan oldin: navbat to'liq bo'shaguncha yuboradi. Tarmoq yo'q bo'lsa darhol false
   * (navbat bo'shatilmasdan topshirib bo'lmaydi), parallel yuborish tugashini esa kutadi.
   */
  const drain = useCallback(
    async (timeoutMs = 20_000): Promise<boolean> => {
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        if (await flush()) return true;
        if (closedRef.current || failuresRef.current > 0) return false;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return false;
    },
    [flush],
  );

  const syncState: SyncState =
    browserOffline || networkDown
      ? "offline"
      : queueSize > 0 || pending.size > 0
        ? "syncing"
        : "saved";

  return {
    ready,
    answers,
    pending,
    queueSize,
    syncState,
    persistent,
    offsetMs,
    deadlineAt,
    conflict,
    select,
    recordFocusLost,
    flush,
    drain,
    setActiveQuestion,
    /** Topshirishdan oldin oxirgi savol vaqtlarini yuborish. */
    beatNow: () => beatRef.current(),
  };
}
