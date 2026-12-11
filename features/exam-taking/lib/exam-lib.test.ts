import { describe, expect, it } from "vitest";

import {
  bestOffset,
  computeClockOffset,
  crossedAnnouncement,
  formatRemaining,
  remainingMs,
} from "./clock";
import { keyToAction } from "./keyboard";
import { countUnanswered, navState, stepIndex } from "./nav";
import {
  answerKey,
  backoffMs,
  classifyResponse,
  createSeqGenerator,
  orderForSync,
  type QueueItem,
} from "./queue";

describe("vaqt sinxroni", () => {
  it("offset: yo'lning yarmi bilan tuzatiladi", () => {
    // mijoz soati 10 s orqada: yuborildi 1000, qabul 1200 (rtt 200), server 11 100 ni aytdi
    expect(computeClockOffset(1000, 1200, new Date(11_100).toISOString())).toBe(10_000);
  });

  it("noto'g'ri server vaqti — offset 0", () => {
    expect(computeClockOffset(1, 2, "xato")).toBe(0);
  });

  it("eng qisqa yo'lli o'lchov tanlanadi", () => {
    expect(
      bestOffset([
        { offset: 500, rtt: 900 },
        { offset: 120, rtt: 80 },
        { offset: 300, rtt: 400 },
      ]),
    ).toBe(120);
    expect(bestOffset([])).toBe(0);
  });

  it("qolgan vaqt server vaqti bo'yicha, manfiy emas", () => {
    const deadline = new Date(100_000).toISOString();
    expect(remainingMs(deadline, 50_000, 10_000)).toBe(40_000);
    expect(remainingMs(deadline, 200_000, 0)).toBe(0);
  });

  it("format: MM:SS va H:MM:SS, yuqoriga yaxlitlash", () => {
    expect(formatRemaining(65_000)).toBe("01:05");
    expect(formatRemaining(3_723_000)).toBe("1:02:03");
    expect(formatRemaining(400)).toBe("00:01");
    expect(formatRemaining(0)).toBe("00:00");
  });

  it("10/5/1 daqiqa chegarasidan o'tganda bir marta e'lon", () => {
    expect(crossedAnnouncement(300_500, 299_900)).toBe(5);
    expect(crossedAnnouncement(299_900, 299_000)).toBeNull();
    expect(crossedAnnouncement(61_000, 59_000)).toBe(1);
  });
});

describe("klaviatura", () => {
  it("1–4 va A–D variant tanlaydi", () => {
    expect(keyToAction({ key: "1" }, 4)).toEqual({ type: "select", index: 0 });
    expect(keyToAction({ key: "4" }, 4)).toEqual({ type: "select", index: 3 });
    expect(keyToAction({ key: "b" }, 4)).toEqual({ type: "select", index: 1 });
    expect(keyToAction({ key: "D" }, 4)).toEqual({ type: "select", index: 3 });
  });

  it("variantdan tashqari tugma — hech narsa (To'g'ri/Noto'g'ri savolda 3)", () => {
    expect(keyToAction({ key: "3" }, 2)).toBeNull();
    expect(keyToAction({ key: "c" }, 2)).toBeNull();
    expect(keyToAction({ key: "5" }, 4)).toBeNull();
    expect(keyToAction({ key: "x" }, 4)).toBeNull();
  });

  it("strelkalar navigatsiya qiladi", () => {
    expect(keyToAction({ key: "ArrowLeft" }, 4)).toEqual({ type: "prev" });
    expect(keyToAction({ key: "ArrowRight" }, 4)).toEqual({ type: "next" });
  });

  it("matn maydoni, modifikator yoki ushlab turish — e'tiborsiz", () => {
    expect(keyToAction({ key: "1", targetTag: "INPUT" }, 4)).toBeNull();
    expect(keyToAction({ key: "a", targetEditable: true }, 4)).toBeNull();
    expect(keyToAction({ key: "a", ctrlKey: true }, 4)).toBeNull();
    expect(keyToAction({ key: "2", repeat: true }, 4)).toBeNull();
  });
});

describe("navigatsiya holati", () => {
  it("ustuvorlik: hozirgi > belgilangan > javob berilgan > berilmagan", () => {
    expect(navState({ current: true, flagged: true, answered: true })).toBe("current");
    expect(navState({ current: false, flagged: true, answered: true })).toBe("flagged");
    expect(navState({ current: false, flagged: false, answered: true })).toBe("answered");
    expect(navState({ current: false, flagged: false, answered: false })).toBe("unanswered");
  });

  it("javobsizlar soni va chegaradagi qadam", () => {
    expect(countUnanswered(["a", "b", "c"], new Set(["b"]))).toBe(2);
    expect(stepIndex(0, -1, 5)).toBe(0);
    expect(stepIndex(4, 1, 5)).toBe(4);
    expect(stepIndex(2, 1, 5)).toBe(3);
  });
});

describe("offline navbat", () => {
  const item = (seq: number, aq: string, attemptId = "A"): QueueItem => ({
    key: answerKey(attemptId, aq),
    kind: "answer",
    attemptId,
    attemptQuestionId: aq,
    optionId: "o",
    clientSeq: seq,
    idempotencyKey: `k${seq}`,
  });

  it("faqat shu urinish, client_seq tartibida", () => {
    const out = orderForSync([item(30, "q3"), item(10, "q1"), item(20, "q2", "B")], "A");
    expect(out.map((i) => i.clientSeq)).toEqual([10, 30]);
  });

  it("tartib raqami har doim o'sadi (bir millisekundda ham)", () => {
    const gen = createSeqGenerator(() => 5);
    const a = gen();
    const b = gen();
    const c = gen();
    expect(a).toBe(5000);
    expect(b).toBe(5001);
    expect(c).toBe(5002);
    expect(Number.isSafeInteger(createSeqGenerator()())).toBe(true);
  });

  it("server javobini tasniflash", () => {
    expect(classifyResponse(null, null)).toEqual({ action: "retry" });
    expect(classifyResponse(503, {})).toEqual({ action: "retry" });
    expect(classifyResponse(200, { ok: true, data: { status: "saved" } })).toEqual({
      action: "done",
    });
    expect(classifyResponse(200, { ok: true, data: { status: "duplicate" } })).toEqual({
      action: "done",
    });
    expect(
      classifyResponse(200, { ok: true, data: { status: "stale", optionId: "x", clientSeq: 9 } }),
    ).toEqual({
      action: "done",
      serverOptionId: "x",
      serverSeq: 9,
    });
    expect(classifyResponse(200, { ok: true, data: { status: "time_up" } })).toEqual({
      action: "closed",
      reason: "time_up",
    });
    expect(classifyResponse(422, { ok: false })).toEqual({ action: "drop" });
  });

  it("qayta urinish kutishi o'sadi va 15 s dan oshmaydi", () => {
    expect([1, 2, 3, 4, 10].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 15_000]);
  });
});
