/* eslint-disable no-console -- yuk testi: hisobot terminalga chiqariladi */
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

import { deleteE2EOrg } from "../e2e/support/cleanup";
import { adminClient, randomPassword, randomSuffix } from "../e2e/support/fixture-data";
import { rowsPresent, seedAuthUser, seedWrite } from "../e2e/support/seed";
import type { Database } from "../lib/supabase/database.types";

/**
 * 10-bosqich, 4-band — YUK TESTI: N o'quvchi (standart 100) BIR VAQTDA javob saqlaydi.
 *
 *   npm run test:load                    — to'liq yo'l: HTTP → Next.js (production) → Supabase
 *   LOAD_TARGET=db npm run test:load     — Next.js'siz, to'g'ridan-to'g'ri Supabase RPC (qatlamni ajratish)
 *   LOAD_STUDENTS=50 LOAD_ANSWERS=5 ...  — hajmni o'zgartirish
 *   LOAD_BASE_URL=https://... ...        — tayyor serverga (masalan, Vercel) qarshi
 *
 * Tayyorlov (o'lchanmaydi): alohida E2E tashkiloti, o'qituvchi, N o'quvchi (sinf), M savollik imtihon;
 * har o'quvchi tizimga kiradi va imtihonni boshlaydi. O'lchov: hamma o'quvchi bir lahzada boshlab,
 * M ta savolga ketma-ket javob beradi (real o'quvchi kabi), so'ng har biri oxirgi javobni AYNAN shu
 * idempotency kaliti bilan qayta yuboradi (takror — "duplicate", bazada o'zgarish yo'q).
 * Tekshiruv: xatolar 0; bazada aynan N×M javob; har javob oxirgi yuborilgan variantga teng.
 * Hisobot: test-results/load-report-<target>.md va .json. Oxirida hamma ma'lumot o'chiriladi.
 */
test.describe.configure({ mode: "serial" });

const TARGET = process.env.LOAD_TARGET === "db" ? "db" : "app";
const STUDENTS = clampInt(process.env.LOAD_STUDENTS, 100, 1, 500);
const ANSWERS = clampInt(process.env.LOAD_ANSWERS, 10, 1, 50);

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Yuk testi: .env.local da ${name} bo'lishi kerak`);
  return v;
};
const SUPABASE_URL = env("NEXT_PUBLIC_SUPABASE_URL");
const ANON_KEY = env("NEXT_PUBLIC_SUPABASE_ANON_KEY");

type Student = {
  index: number;
  id: string;
  email: string;
  password: string;
  cookie: string;
  accessToken: string;
  attemptId: string;
  questions: { id: string; options: string[] }[];
  lastSent: Map<string, { optionId: string; idempotencyKey: string; clientSeq: number }>;
};

type Sample = { ms: number; ok: boolean; status: string; phase: "answer" | "repeat" };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Cheklangan parallellik bilan bajarish (tayyorlov bosqichi Supabase limitlariga urilmasin). */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await fn(item);
    }
  });
  await Promise.all(workers);
}

/** Vaqtinchalik xato yoki 429 (Supabase Auth limiti) bo'lsa kutib qayta uriniladi. */
async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 10): Promise<T> {
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      const status = (e as { status?: number }).status;
      const wait = status === 429 ? 15_000 : 1_000 * i;
      if (i < attempts) await sleep(wait);
    }
  }
  throw new Error(`${label}: ${String((lastError as Error)?.message ?? lastError)}`);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)]!;
}

const admin = adminClient();
const suffix = randomSuffix();
const orgSlug = `e2e-${suffix}`;
let orgId = "";
let examId = "";
const students: Student[] = [];

test.beforeAll(async () => {
  test.setTimeout(30 * 60_000);
  const t0 = Date.now();
  console.log(`[load] tayyorlov: ${STUDENTS} o'quvchi, ${ANSWERS} savol, rejim=${TARGET}`);

  orgId = randomUUID();
  await seedWrite(
    "org",
    () =>
      admin.from("organizations").insert({ id: orgId, name: `E2E test ${suffix}`, slug: orgSlug }),
    rowsPresent(() => admin.from("organizations").select("id").eq("id", orgId)),
  );

  // O'qituvchi (bank va imtihon egasi)
  const teacherEmail = `e2e-teacher-${suffix}@example.com`;
  const teacherId = await seedAuthUser(admin, { email: teacherEmail, password: randomPassword() });

  // O'quvchilar: auth hisoblari parallel (8 tadan), keyin profil/a'zolik bitta so'rov bilan
  const pending = Array.from({ length: STUDENTS }, (_, i) => i + 1);
  const created: { index: number; id: string; email: string; password: string }[] = [];
  await pool(pending, 8, async (i) => {
    const login = `load${String(i).padStart(3, "0")}`;
    const email = `${login}@${orgSlug}.edutest.local`;
    const password = randomPassword();
    const id = await seedAuthUser(admin, { email, password });
    created.push({ index: i, id, email, password });
  });
  created.sort((a, b) => a.index - b.index);

  const profiles = [
    { id: teacherId, organization_id: orgId, login: "load.teacher", full_name: "Yuk O'qituvchi" },
    ...created.map((c) => ({
      id: c.id,
      organization_id: orgId,
      login: `load${String(c.index).padStart(3, "0")}`,
      full_name: `Yuk O'quvchi ${c.index}`,
    })),
  ].map((p) => ({ ...p, must_change_password: false }));
  const allIds = profiles.map((p) => p.id);
  await seedWrite(
    "profiles",
    () => admin.from("profiles").insert(profiles),
    rowsPresent(() => admin.from("profiles").select("id").in("id", allIds), allIds.length),
  );
  const members = [
    { organization_id: orgId, user_id: teacherId, role: "teacher" as const },
    ...created.map((c) => ({ organization_id: orgId, user_id: c.id, role: "student" as const })),
  ];
  await seedWrite(
    "members",
    () => admin.from("organization_members").insert(members),
    rowsPresent(
      () => admin.from("organization_members").select("user_id").in("user_id", allIds),
      allIds.length,
    ),
  );

  const classId = randomUUID();
  await seedWrite(
    "class",
    () =>
      admin.from("classes").insert({
        id: classId,
        organization_id: orgId,
        name: "Yuk-9",
        academic_year: "2026-2027",
        teacher_id: teacherId,
      }),
    rowsPresent(() => admin.from("classes").select("id").eq("id", classId)),
  );
  await seedWrite(
    "class_students",
    () =>
      admin
        .from("class_students")
        .insert(created.map((c) => ({ class_id: classId, student_id: c.id }))),
    rowsPresent(
      () => admin.from("class_students").select("student_id").eq("class_id", classId),
      created.length,
    ),
  );

  // Bank: M savol × 4 variant, kalit — 1-variant
  const bankId = randomUUID();
  await seedWrite(
    "bank",
    () =>
      admin.from("question_banks").insert({
        id: bankId,
        organization_id: orgId,
        owner_id: teacherId,
        title: "Yuk testi banki",
      }),
    rowsPresent(() => admin.from("question_banks").select("id").eq("id", bankId)),
  );
  const questions = Array.from({ length: ANSWERS }, (_, k) => ({
    id: randomUUID(),
    bank_id: bankId,
    text: `Yuk testi savoli ${k + 1}`,
  }));
  const qIds = questions.map((q) => q.id);
  await seedWrite(
    "questions",
    () => admin.from("questions").insert(questions),
    rowsPresent(() => admin.from("questions").select("id").in("id", qIds), qIds.length),
  );
  const options = questions.flatMap((q) =>
    [1, 2, 3, 4].map((position) => ({
      id: randomUUID(),
      question_id: q.id,
      position,
      text: `Variant ${position}`,
    })),
  );
  await seedWrite(
    "options",
    () => admin.from("question_options").insert(options),
    rowsPresent(
      () => admin.from("question_options").select("id").in("question_id", qIds),
      options.length,
    ),
  );
  await seedWrite(
    "keys",
    () =>
      admin.from("question_answer_keys").insert(
        questions.map((q) => ({
          question_id: q.id,
          correct_option_id: options.find((o) => o.question_id === q.id && o.position === 1)!.id,
        })),
      ),
    rowsPresent(
      () => admin.from("question_answer_keys").select("question_id").in("question_id", qIds),
      qIds.length,
    ),
  );

  examId = randomUUID();
  await seedWrite(
    "exam",
    () =>
      admin.from("exams").insert({
        id: examId,
        organization_id: orgId,
        bank_id: bankId,
        created_by: teacherId,
        title: "Yuk testi imtihoni",
        status: "active",
        duration_minutes: 120,
        start_at: new Date(Date.now() - 60_000).toISOString(),
        end_at: new Date(Date.now() + 6 * 3600_000).toISOString(),
        question_count: ANSWERS,
        question_points: 1,
        max_attempts: 1,
        anti_cheat: false,
        result_visibility: "none",
      }),
    rowsPresent(() => admin.from("exams").select("id").eq("id", examId)),
  );
  await seedWrite(
    "assignment",
    () => admin.from("exam_assignments").insert({ exam_id: examId, class_id: classId }),
    rowsPresent(() => admin.from("exam_assignments").select("exam_id").eq("exam_id", examId)),
  );

  // Har o'quvchi tizimga kiradi (cookie va token olinadi) va imtihonni boshlaydi.
  // Supabase Auth parol bilan kirishni IP bo'yicha cheklaydi (standart: 5 daqiqada 150) — 429 da kutiladi.
  let done = 0;
  await pool(created, 5, async (c) => {
    const session = await withRetry(`kirish ${c.email}`, async () => {
      const jar = new Map<string, string>();
      const sb = createServerClient<Database>(SUPABASE_URL, ANON_KEY, {
        cookies: {
          getAll: () => [...jar].map(([name, value]) => ({ name, value })),
          setAll: (list) => {
            for (const { name, value } of list) {
              if (value) jar.set(name, value);
              else jar.delete(name);
            }
          },
        },
      });
      const { data, error } = await sb.auth.signInWithPassword({
        email: c.email,
        password: c.password,
      });
      if (error || !data.session)
        throw Object.assign(new Error(error?.message ?? "sessiya yo'q"), { status: error?.status });
      await sleep(0); // cookie yozuvi (setAll) tugashini kutish
      const cookie = [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
      if (!cookie) throw new Error("sessiya cookie'si yozilmadi");
      return { cookie, accessToken: data.session.access_token };
    });

    const db = studentDb(session.accessToken);
    const attemptId = await withRetry(`boshlash ${c.email}`, async () => {
      const { data, error } = await db.rpc("start_exam_attempt", { p_exam: examId });
      if (error) throw Object.assign(new Error(error.message), { status: 0 });
      return (data as { attemptId: string }).attemptId;
    });
    const state = await withRetry(`holat ${c.email}`, async () => {
      const { data, error } = await db.rpc("get_attempt_state", { p_attempt: attemptId });
      if (error) throw Object.assign(new Error(error.message), { status: 0 });
      return data as { questions: { id: string; options: { id: string }[] }[] };
    });
    students.push({
      ...c,
      ...session,
      attemptId,
      questions: state.questions.map((q) => ({ id: q.id, options: q.options.map((o) => o.id) })),
      lastSent: new Map(),
    });
    done++;
    if (done % 20 === 0) console.log(`[load] tayyor: ${done}/${created.length}`);
  });
  students.sort((a, b) => a.index - b.index);
  console.log(`[load] tayyorlov tugadi: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
});

test.afterAll(async () => {
  test.setTimeout(10 * 60_000);
  if (!orgId) return;
  const problems = await deleteE2EOrg(admin, { id: orgId, slug: orgSlug });
  for (const p of problems) console.warn(`[load] tozalashda muammo: ${p}`);
  console.log(
    problems.length
      ? "[load] tozalash: muammolar bor (yuqorida)"
      : "[load] test ma'lumotlari o'chirildi",
  );
});

function studentDb(accessToken: string) {
  return createClient<Database>(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

async function saveOnce(
  baseURL: string,
  s: Student,
  body: { attemptQuestionId: string; optionId: string; clientSeq: number; idempotencyKey: string },
): Promise<{ ok: boolean; status: string }> {
  if (TARGET === "db") {
    const { data, error } = await studentDb(s.accessToken).rpc("save_answer", {
      p_attempt_question: body.attemptQuestionId,
      p_option: body.optionId,
      p_client_seq: body.clientSeq,
      p_idempotency_key: body.idempotencyKey,
    });
    if (error) return { ok: false, status: `rpc:${error.code}` };
    return { ok: true, status: (data as { status: string }).status };
  }
  const res = await fetch(`${baseURL}/api/attempts/${s.attemptId}/answers`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL, cookie: s.cookie },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as
    { ok: true; data: { status: string } } | { ok: false; error: { code: string } } | null;
  if (!res.ok || !json?.ok)
    return { ok: false, status: `http:${res.status}:${json && !json.ok ? json.error.code : "?"}` };
  return { ok: true, status: json.data.status };
}

test(`${STUDENTS} o'quvchi bir vaqtda ${ANSWERS} tadan javob saqlaydi (${TARGET})`, async ({
  baseURL,
}) => {
  test.setTimeout(30 * 60_000);
  expect(students).toHaveLength(STUDENTS);
  const base = baseURL!;
  const samples: Sample[] = [];

  async function timed(phase: Sample["phase"], fn: () => Promise<{ ok: boolean; status: string }>) {
    const start = performance.now();
    let r: { ok: boolean; status: string };
    try {
      r = await fn();
    } catch (e) {
      r = { ok: false, status: `tarmoq:${(e as Error).name}` };
    }
    samples.push({ ms: performance.now() - start, ok: r.ok, status: r.status, phase });
    return r;
  }

  // Hamma o'quvchi bir lahzada boshlaydi
  const wallStart = performance.now();
  await Promise.all(
    students.map(async (s) => {
      let seq = 0;
      for (const q of s.questions) {
        const optionId = q.options[Math.floor(Math.random() * q.options.length)]!;
        const body = {
          attemptQuestionId: q.id,
          optionId,
          clientSeq: ++seq,
          idempotencyKey: randomUUID(),
        };
        const r = await timed("answer", () => saveOnce(base, s, body));
        if (r.ok) s.lastSent.set(q.id, body);
      }
      // Takror: oxirgi javob aynan shu kalit bilan — bazada o'zgarish bo'lmasligi kerak
      const lastQ = s.questions[s.questions.length - 1]!;
      const last = s.lastSent.get(lastQ.id);
      if (last)
        await timed("repeat", () => saveOnce(base, s, { attemptQuestionId: lastQ.id, ...last }));
    }),
  );
  const wallMs = performance.now() - wallStart;

  // Bazani tekshirish (service role): aynan N×M javob, har biri oxirgi yuborilgan variant
  const attemptIds = students.map((s) => s.attemptId);
  const rows: { attempt_question_id: string; selected_option_id: string | null }[] = [];
  for (let i = 0; i < attemptIds.length; i += 20) {
    const { data, error } = await admin
      .from("student_answers")
      .select("attempt_question_id, selected_option_id")
      .in("attempt_id", attemptIds.slice(i, i + 20));
    if (error) throw new Error(`student_answers: ${error.message}`);
    rows.push(...(data ?? []));
  }
  const expected = new Map<string, string>();
  for (const s of students) for (const [qid, b] of s.lastSent) expected.set(qid, b.optionId);
  const mismatched = rows.filter(
    (r) => expected.get(r.attempt_question_id) !== r.selected_option_id,
  );

  // Hisobot
  const answers = samples.filter((x) => x.phase === "answer");
  const repeats = samples.filter((x) => x.phase === "repeat");
  const ms = answers.map((x) => x.ms).sort((a, b) => a - b);
  const errors = samples.filter((x) => !x.ok);
  const byStatus = new Map<string, number>();
  for (const x of samples)
    byStatus.set(`${x.phase}:${x.status}`, (byStatus.get(`${x.phase}:${x.status}`) ?? 0) + 1);
  const f = (n: number) => `${Math.round(n)} ms`;
  const report = {
    target: TARGET,
    baseURL: TARGET === "app" ? base : SUPABASE_URL,
    when: new Date().toISOString(),
    students: STUDENTS,
    answersPerStudent: ANSWERS,
    requests: samples.length,
    wallSeconds: +(wallMs / 1000).toFixed(2),
    throughputPerSecond: +(answers.length / (wallMs / 1000)).toFixed(1),
    latencyMs: {
      min: Math.round(ms[0] ?? 0),
      avg: Math.round(ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length)),
      p50: Math.round(percentile(ms, 50)),
      p90: Math.round(percentile(ms, 90)),
      p95: Math.round(percentile(ms, 95)),
      p99: Math.round(percentile(ms, 99)),
      max: Math.round(ms[ms.length - 1] ?? 0),
    },
    errors: errors.length,
    statuses: Object.fromEntries(byStatus),
    db: {
      expectedAnswers: STUDENTS * ANSWERS,
      storedAnswers: rows.length,
      mismatched: mismatched.length,
    },
    repeatsDuplicate: repeats.filter((x) => x.status === "duplicate").length,
  };

  const md = [
    `# Yuk testi hisoboti (${TARGET === "app" ? "HTTP → Next.js → Supabase" : "to'g'ridan-to'g'ri Supabase"})`,
    "",
    `- Sana: ${report.when}`,
    `- Manzil: ${report.baseURL}`,
    `- O'quvchilar: **${STUDENTS}** (bir vaqtda), har biri ${ANSWERS} ta javob + 1 takror`,
    `- So'rovlar: ${report.requests}, umumiy vaqt: ${report.wallSeconds} s, o'tkazuvchanlik: ${report.throughputPerSecond} javob/s`,
    "",
    "| Ko'rsatkich | Qiymat |",
    "| --- | --- |",
    `| min | ${f(report.latencyMs.min)} |`,
    `| o'rtacha | ${f(report.latencyMs.avg)} |`,
    `| p50 (mediana) | ${f(report.latencyMs.p50)} |`,
    `| p90 | ${f(report.latencyMs.p90)} |`,
    `| p95 | ${f(report.latencyMs.p95)} |`,
    `| p99 | ${f(report.latencyMs.p99)} |`,
    `| max | ${f(report.latencyMs.max)} |`,
    `| xatolar | ${report.errors} |`,
    `| bazada javoblar | ${report.db.storedAnswers} / ${report.db.expectedAnswers} |`,
    `| noto'g'ri saqlangan | ${report.db.mismatched} |`,
    `| takror → duplicate | ${report.repeatsDuplicate} / ${repeats.length} |`,
    "",
    "Holatlar: " + [...byStatus].map(([k, v]) => `${k}=${v}`).join(", "),
    "",
  ].join("\n");

  const dir = join(process.cwd(), "test-results");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `load-report-${TARGET}.md`), md);
  writeFileSync(join(dir, `load-report-${TARGET}.json`), JSON.stringify(report, null, 2));
  console.log(`\n${md}`);

  // Talablar: xato yo'q; bazada aynan N×M javob, hammasi oxirgi yuborilgan variant; takror o'zgartirmaydi
  expect(errors, `xatolar: ${[...new Set(errors.map((x) => x.status))].join(", ")}`).toHaveLength(
    0,
  );
  expect(rows).toHaveLength(STUDENTS * ANSWERS);
  expect(mismatched).toHaveLength(0);
  expect(report.repeatsDuplicate).toBe(repeats.length);
});
