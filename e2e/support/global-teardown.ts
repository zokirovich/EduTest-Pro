import { existsSync, rmSync } from "node:fs";

import { adminClient, LOCAL_IP_KEYS, loadState, STATE_FILE } from "./fixture-data";

/** E2E dan keyin: test foydalanuvchilari, tashkiloti va hisoblagichlari o'chiriladi. */
export default async function globalTeardown() {
  if (!existsSync(STATE_FILE)) return;
  const state = loadState();
  const admin = adminClient();
  const users = [
    state.teacher,
    state.owner,
    state.student,
    state.freshStudent,
    state.lockedStudent,
  ];

  // Import fayllari (Storage): tasdiqlanmagan ishlar fayllari ham o'chiriladi
  const { data: jobs } = await admin
    .from("import_jobs")
    .select("storage_path")
    .eq("organization_id", state.orgId);
  const paths = (jobs ?? []).map((j) => j.storage_path).filter((p): p is string => Boolean(p));
  if (paths.length) await admin.storage.from("question-imports").remove(paths);

  // Avval imtihonlar (urinish/natijalar CASCADE) va banklar — ular profillarga RESTRICT bilan bog'langan.
  await admin.from("exams").delete().eq("organization_id", state.orgId);
  await admin.from("question_banks").delete().eq("organization_id", state.orgId);

  // Testlar davomida yaratilgan (UI va import orqali) o'quvchilar ham — tashkilotdagi barcha profillar.
  const { data: profiles } = await admin
    .from("profiles")
    .select("id, login")
    .eq("organization_id", state.orgId);
  const ids = new Set([...users.map((u) => u.id), ...(profiles ?? []).map((p) => p.id)]);
  const logins = [...users.map((u) => u.login), ...(profiles ?? []).map((p) => p.login)];

  // auth.users o'chirilsa profiles, a'zolik va sinf a'zoligi CASCADE bilan o'chadi.
  for (const id of ids) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.warn(`[e2e teardown] ${id}: ${error.message}`);
  }
  const { error: orgErr } = await admin.from("organizations").delete().eq("id", state.orgId);
  if (orgErr) console.warn(`[e2e teardown] org: ${orgErr.message}`);

  const keys = [
    ...LOCAL_IP_KEYS,
    `id:${state.teacher.email}`,
    ...logins.map((l) => `id:${l}@${state.orgSlug}`),
    ...users.map((u) => `id:${u.email}`),
  ];
  await admin.from("auth_throttle").delete().in("key", keys);

  rmSync(STATE_FILE, { force: true });
}
