import { existsSync, rmSync } from "node:fs";

import { adminClient, LOCAL_IP_KEYS, loadState, STATE_FILE } from "./fixture-data";

/** E2E dan keyin: test foydalanuvchilari, tashkiloti va hisoblagichlari o'chiriladi. */
export default async function globalTeardown() {
  if (!existsSync(STATE_FILE)) return;
  const state = loadState();
  const admin = adminClient();
  const users = [state.teacher, state.student, state.freshStudent, state.lockedStudent];

  // Avval imtihonlar (urinish/natijalar CASCADE) va banklar — ular profillarga RESTRICT bilan bog'langan.
  await admin.from("exams").delete().eq("organization_id", state.orgId);
  await admin.from("question_banks").delete().eq("organization_id", state.orgId);

  // auth.users o'chirilsa profiles, a'zolik va sinf a'zoligi CASCADE bilan o'chadi.
  for (const u of users) {
    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) console.warn(`[e2e teardown] ${u.login}: ${error.message}`);
  }
  const { error: orgErr } = await admin.from("organizations").delete().eq("id", state.orgId);
  if (orgErr) console.warn(`[e2e teardown] org: ${orgErr.message}`);

  const keys = [
    ...LOCAL_IP_KEYS,
    `id:${state.teacher.email}`,
    ...users.map((u) => `id:${u.login}@${state.orgSlug}`),
    ...users.map((u) => `id:${u.email}`),
  ];
  await admin.from("auth_throttle").delete().in("key", keys);

  rmSync(STATE_FILE, { force: true });
}
