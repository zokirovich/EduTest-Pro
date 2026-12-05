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
 * E2E oldidan: alohida test tashkiloti, 1 o'qituvchi, 3 o'quvchi va sinf yaratiladi.
 * Demo/seed ma'lumotlarga tegilmaydi. Oxirida global-teardown hammasini o'chiradi.
 */
export default async function globalSetup() {
  const admin = adminClient();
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
    role: "teacher" | "student",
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

  // Oldingi ishga tushishlardan qolgan IP hisoblagichlari testga xalaqit bermasin.
  await admin.from("auth_throttle").delete().in("key", LOCAL_IP_KEYS);

  const state: E2EState = {
    orgId: org.id,
    orgSlug,
    classId: cls.id,
    teacher,
    student,
    freshStudent,
    lockedStudent,
  };
  saveState(state);
}
