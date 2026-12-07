import { existsSync, rmSync } from "node:fs";

import { deleteE2EOrg } from "./cleanup";
import { adminClient, LOCAL_IP_KEYS, loadState, STATE_FILE } from "./fixture-data";

/**
 * E2E dan keyin: test tashkiloti, uning foydalanuvchilari (yetim auth hisoblari ham) va
 * hisoblagichlari o'chiriladi. Har qadam tekshiriladi; tarmoq uzilsa qayta uriniladi.
 * Biror narsa o'chmasa — aniq xabar beriladi va keyingi ishga tushirishdagi global-setup
 * (sweepStaleE2E) qoldiqni baribir tozalaydi.
 */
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

  // auth_throttle kalitlari login bo'yicha: profillar o'chishidan oldin yig'iladi
  const { data: profiles } = await admin
    .from("profiles")
    .select("login")
    .eq("organization_id", state.orgId);
  const logins = [...users.map((u) => u.login), ...(profiles ?? []).map((p) => p.login)];

  const problems = await deleteE2EOrg(
    admin,
    { id: state.orgId, slug: state.orgSlug },
    { extraUserIds: users.map((u) => u.id) },
  );
  for (const p of problems) console.warn(`[e2e teardown] ${p}`);

  const keys = [
    ...LOCAL_IP_KEYS,
    `id:${state.teacher.email}`,
    ...logins.map((l) => `id:${l}@${state.orgSlug}`),
    ...users.map((u) => `id:${u.email}`),
  ];
  const { error: thrErr } = await admin.from("auth_throttle").delete().in("key", keys);
  if (thrErr) console.warn(`[e2e teardown] auth_throttle: ${thrErr.message}`);

  rmSync(STATE_FILE, { force: true });
}
