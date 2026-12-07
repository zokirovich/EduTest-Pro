import { sweepStaleE2E } from "./cleanup";
import {
  adminClient,
  LOCAL_IP_KEYS,
  randomPassword,
  randomSuffix,
  saveState,
  type E2EState,
  type E2EUser,
} from "./fixture-data";

/**
 * E2E oldidan: alohida test tashkiloti, egasi (owner), 1 o'qituvchi, 3 o'quvchi va sinf yaratiladi.
 * Demo/seed ma'lumotlarga tegilmaydi. Oxirida global-teardown hammasini o'chiradi.
 */
export default async function globalSetup() {
  const admin = adminClient();

  // Avvalgi uzilgan/yiqilgan ishga tushirishlar qoldiqlari (1 soatdan eski E2E tashkilotlari va
  // yetim E2E hisoblari). Faqat E2E naqshiga mos yozuvlarga tegiladi.
  const swept = await sweepStaleE2E(admin);
  if (swept.orgs || swept.users) {
    console.warn(
      `[e2e setup] eski E2E qoldiqlari tozalandi: ${swept.orgs} tashkilot, ${swept.users} yetim hisob`,
    );
  }
  for (const p of swept.problems) console.warn(`[e2e setup] tozalashda muammo: ${p}`);

  const suffix = randomSuffix();
  const orgSlug = `e2e-${suffix}`;

  const { data: org, error: orgError } = await admin
    .from("organizations")
    .insert({ name: `E2E test ${suffix}`, slug: orgSlug })
    .select("id")
    .single();
  if (orgError || !org) throw new Error(`E2E org: ${orgError?.message}`);

  async function makeUser(
    login: string,
    fullName: string,
    role: "owner" | "teacher" | "student",
    mustChangePassword: boolean,
    email: string,
  ): Promise<E2EUser> {
    const password = randomPassword();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !data.user) throw new Error(`E2E user ${login}: ${error?.message}`);
    const id = data.user.id;

    const { error: pErr } = await admin.from("profiles").insert({
      id,
      organization_id: org!.id,
      login,
      full_name: fullName,
      must_change_password: mustChangePassword,
    });
    if (pErr) throw new Error(`E2E profile ${login}: ${pErr.message}`);

    const { error: mErr } = await admin
      .from("organization_members")
      .insert({ organization_id: org!.id, user_id: id, role });
    if (mErr) throw new Error(`E2E member ${login}: ${mErr.message}`);

    return { id, login, email, password, fullName };
  }

  const teacher = await makeUser(
    "e2e.teacher",
    "E2E O'qituvchi",
    "teacher",
    false,
    `e2e-teacher-${suffix}@example.com`,
  );
  const owner = await makeUser(
    "e2e.owner",
    "E2E Direktor",
    "owner",
    false,
    `e2e-owner-${suffix}@example.com`,
  );
  const studentEmail = (login: string) => `${login}@${orgSlug}.edutest.local`;
  const student = await makeUser(
    "e2e.student",
    "E2E O'quvchi",
    "student",
    false,
    studentEmail("e2e.student"),
  );
  const freshStudent = await makeUser(
    "e2e.fresh",
    "E2E Yangi O'quvchi",
    "student",
    true,
    studentEmail("e2e.fresh"),
  );
  const lockedStudent = await makeUser(
    "e2e.locked",
    "E2E Bloklanuvchi",
    "student",
    false,
    studentEmail("e2e.locked"),
  );

  const { data: cls, error: cErr } = await admin
    .from("classes")
    .insert({
      organization_id: org.id,
      name: "E2E-A",
      academic_year: "2026-2027",
      teacher_id: teacher.id,
    })
    .select("id")
    .single();
  if (cErr || !cls) throw new Error(`E2E class: ${cErr?.message}`);

  const { error: csErr } = await admin
    .from("class_students")
    .insert(
      [student, freshStudent, lockedStudent].map((s) => ({ class_id: cls.id, student_id: s.id })),
    );
  if (csErr) throw new Error(`E2E class_students: ${csErr.message}`);

  // --- Dashboard uchun: bank, 2 savol, yakunlangan va faol imtihon, 2 ta baholangan natija ---
  const { data: bank, error: bErr } = await admin
    .from("question_banks")
    .insert({ organization_id: org.id, owner_id: teacher.id, title: "E2E bank" })
    .select("id")
    .single();
  if (bErr || !bank) throw new Error(`E2E bank: ${bErr?.message}`);

  type Q = {
    id: string;
    options: { id: string; position: number; text: string }[];
    correct: string;
  };
  const questions: Q[] = [];
  for (const [text, opts, correctIdx] of [
    ["2 + 2 = ?", ["4", "5"], 0],
    ["HTML nima?", ["Belgilash tili", "Ma'lumotlar bazasi"], 0],
  ] as const) {
    const { data: q, error: qErr } = await admin
      .from("questions")
      .insert({ bank_id: bank.id, text, points: 1 })
      .select("id")
      .single();
    if (qErr || !q) throw new Error(`E2E question: ${qErr?.message}`);
    const { data: os, error: oErr } = await admin
      .from("question_options")
      .insert(opts.map((t, i) => ({ question_id: q.id, position: i + 1, text: t })))
      .select("id, position, text");
    if (oErr || !os) throw new Error(`E2E options: ${oErr?.message}`);
    const sorted = [...os].sort((a, b) => a.position - b.position);
    const correct = sorted[correctIdx]!.id;
    const { error: kErr } = await admin
      .from("question_answer_keys")
      .insert({ question_id: q.id, correct_option_id: correct });
    if (kErr) throw new Error(`E2E key: ${kErr.message}`);
    questions.push({ id: q.id, options: sorted, correct });
  }

  const day = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const completedExamTitle = "E2E yakunlangan imtihon";
  const { data: exams, error: eErr } = await admin
    .from("exams")
    .insert([
      {
        organization_id: org.id,
        bank_id: bank.id,
        created_by: teacher.id,
        title: completedExamTitle,
        status: "completed",
        duration_minutes: 30,
        question_count: 2,
        start_at: new Date(now - 2 * day).toISOString(),
        end_at: new Date(now - day).toISOString(),
      },
      {
        organization_id: org.id,
        bank_id: bank.id,
        created_by: teacher.id,
        title: "E2E faol imtihon",
        status: "active",
        duration_minutes: 30,
        question_count: 2,
        start_at: new Date(now - 60 * 60 * 1000).toISOString(),
        end_at: new Date(now + day).toISOString(),
      },
    ])
    .select("id, status");
  if (eErr || !exams) throw new Error(`E2E exams: ${eErr?.message}`);
  const completedExamId = exams.find((e) => e.status === "completed")!.id;
  const activeExamId = exams.find((e) => e.status === "active")!.id;

  const { error: aErr } = await admin.from("exam_assignments").insert([
    { exam_id: completedExamId, class_id: cls.id },
    { exam_id: activeExamId, class_id: cls.id },
  ]);
  if (aErr) throw new Error(`E2E assignments: ${aErr.message}`);

  // student: 1/2 to'g'ri (50%), lockedStudent: 2/2 (100%) → o'rtacha 75%
  for (const [who, correctFlags] of [
    [student, [true, false]],
    [lockedStudent, [true, true]],
  ] as const) {
    const { data: att, error: tErr } = await admin
      .from("exam_attempts")
      .insert({
        organization_id: org.id,
        exam_id: completedExamId,
        student_id: who.id,
        deadline_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      })
      .select("id")
      .single();
    if (tErr || !att) throw new Error(`E2E attempt: ${tErr?.message}`);

    for (const [i, q] of questions.entries()) {
      const { data: aq, error: aqErr } = await admin
        .from("attempt_questions")
        .insert({
          attempt_id: att.id,
          question_id: q.id,
          position: i + 1,
          points: 1,
          snapshot: { text: `Savol ${i + 1}`, type: "mcq", points: 1, options: q.options },
        })
        .select("id")
        .single();
      if (aqErr || !aq) throw new Error(`E2E attempt_question: ${aqErr?.message}`);
      const wrong = q.options.find((o) => o.id !== q.correct)!.id;
      const { error: saErr } = await admin.from("student_answers").insert({
        attempt_id: att.id,
        attempt_question_id: aq.id,
        selected_option_id: correctFlags[i] ? q.correct : wrong,
      });
      if (saErr) throw new Error(`E2E answer: ${saErr.message}`);
    }

    const { error: sErr } = await admin
      .from("exam_attempts")
      .update({ status: "submitted", submitted_at: new Date().toISOString() })
      .eq("id", att.id);
    if (sErr) throw new Error(`E2E submit: ${sErr.message}`);
    const { error: gErr } = await admin.rpc("grade_attempt", { p_attempt_id: att.id });
    if (gErr) throw new Error(`E2E grade: ${gErr.message}`);
  }

  // Oldingi ishga tushishlardan qolgan IP hisoblagichlari testga xalaqit bermasin.
  await admin.from("auth_throttle").delete().in("key", LOCAL_IP_KEYS);

  const state: E2EState = {
    orgId: org.id,
    orgSlug,
    classId: cls.id,
    teacher,
    owner,
    student,
    freshStudent,
    lockedStudent,
    activeExamId,
    completedExamId,
    completedExamTitle,
  };
  saveState(state);
}
