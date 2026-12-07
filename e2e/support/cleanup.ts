import type { SupabaseClient } from "@supabase/supabase-js";

import { deleteAuthUsers } from "../../lib/supabase/auth-users";
import type { Database } from "../../lib/supabase/database.types";

type Admin = SupabaseClient<Database>;
type AuthUserLite = { id: string; email?: string | null; created_at: string };

/** global-setup yaratadigan tashkilot: slug `e2e-<8 hex>`, nomi "E2E test <8 hex>". */
const E2E_SLUG_RE = /^e2e-[0-9a-f]{8}$/;
const E2E_ORG_NAME_PREFIX = "E2E test ";
/** E2E foydalanuvchilari: xodimlar `e2e-teacher|owner-<hex>@example.com`, o'quvchilar `login@e2e-<hex>.edutest.local`. */
const E2E_EMAIL_RE =
  /^(?:e2e-(?:teacher|owner)-([0-9a-f]{8})@example\.com|[^@\s]+@(e2e-[0-9a-f]{8})\.edutest\.local)$/i;

/** Email E2E naqshiga mos bo'lsa — u tegishli tashkilot slug'i, aks holda null. */
export function e2eSlugOfEmail(email: string | null | undefined): string | null {
  const m = E2E_EMAIL_RE.exec(email ?? "");
  if (!m) return null;
  return m[1] ? `e2e-${m[1].toLowerCase()}` : (m[2] ?? "").toLowerCase();
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Barcha auth foydalanuvchilari (sahifalab; GET — tarmoq xatosida fetch qatlami qayta urinadi). */
export async function listAllAuthUsers(admin: Admin): Promise<AuthUserLite[]> {
  const perPage = 1000;
  const out: AuthUserLite[] = [];
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`listUsers: ${error.message}`);
    // auth-js tipida `users` Pagination'ning indeks imzosi tufayli `any` bo'lib qoladi — aniq tip beramiz
    const users = data.users as AuthUserLite[];
    for (const u of users) out.push({ id: u.id, email: u.email, created_at: u.created_at });
    if (users.length < perPage) break;
  }
  return out;
}

/**
 * E2E tashkilotini to'liq o'chiradi. Tartib RESTRICT bog'lanishlar sababli muhim:
 *   import fayllari → imtihonlar (urinishlar CASCADE) → banklar (savollar, import ishlari CASCADE)
 *   → foydalanuvchilar (profil/a'zolik CASCADE; profili yo'q "yetim" auth hisoblari ham) → tashkilot.
 * Har qadam natijasi tekshiriladi va muammolar qaytariladi (jim o'tib ketmaydi). Bir necha davra:
 * tugallanmagan server amali (masalan, uzilgan import) shu payt yangi qator qo'shgan bo'lishi mumkin.
 */
export async function deleteE2EOrg(
  admin: Admin,
  org: { id: string; slug: string },
  {
    extraUserIds = [],
    authUsers,
  }: { extraUserIds?: readonly string[]; authUsers?: AuthUserLite[] } = {},
): Promise<string[]> {
  let problems: string[] = [];
  let knownUsers = authUsers;
  for (let round = 1; round <= 3; round++) {
    problems = [];
    const note = (step: string, error: { message: string } | null | undefined) => {
      if (error) problems.push(`${step}: ${error.message}`);
    };

    const { data: jobs, error: jobsErr } = await admin
      .from("import_jobs")
      .select("storage_path")
      .eq("organization_id", org.id);
    note("import_jobs", jobsErr);
    const paths = (jobs ?? []).map((j) => j.storage_path).filter((p): p is string => Boolean(p));
    if (paths.length)
      note("storage", (await admin.storage.from("question-imports").remove(paths)).error);

    note("exams", (await admin.from("exams").delete().eq("organization_id", org.id)).error);
    note(
      "question_banks",
      (await admin.from("question_banks").delete().eq("organization_id", org.id)).error,
    );

    const { data: profiles, error: profErr } = await admin
      .from("profiles")
      .select("id")
      .eq("organization_id", org.id);
    note("profiles", profErr);
    if (!knownUsers) {
      try {
        knownUsers = await listAllAuthUsers(admin);
      } catch (err) {
        problems.push(String(err));
      }
    }
    const orphanIds = (knownUsers ?? [])
      .filter((u) => e2eSlugOfEmail(u.email) === org.slug)
      .map((u) => u.id);
    const ids = [...new Set([...extraUserIds, ...(profiles ?? []).map((p) => p.id), ...orphanIds])];
    const notDeleted = await deleteAuthUsers(admin.auth.admin, ids);
    if (notDeleted.length) problems.push(`auth.users o'chirilmadi: ${notDeleted.join(", ")}`);

    const { error: orgErr } = await admin.from("organizations").delete().eq("id", org.id);
    note("organizations", orgErr);
    if (!orgErr && notDeleted.length === 0) return problems;
    if (round < 3) {
      await sleep(2000);
      knownUsers = undefined; // keyingi davrada yangidan o'qiladi
    }
  }
  return problems;
}

/**
 * Oldingi (yiqilgan yoki uzilgan) E2E ishga tushirishlaridan qolgan ma'lumotlarni tozalaydi:
 *   - slug'i `e2e-<8 hex>`, nomi "E2E test " bilan boshlanadigan va `olderThanMs` dan eski tashkilotlar;
 *   - E2E email naqshli, eski, tashkiloti mavjud bo'lmagan yetim auth hisoblari.
 * Faqat shu qat'iy naqshlarga tegiladi: demo va haqiqiy maktab ma'lumotlari o'chmaydi.
 */
export async function sweepStaleE2E(
  admin: Admin,
  { olderThanMs = 60 * 60_000 }: { olderThanMs?: number } = {},
): Promise<{ orgs: number; users: number; problems: string[] }> {
  const cutoff = Date.now() - olderThanMs;
  const problems: string[] = [];

  const { data: orgs, error } = await admin
    .from("organizations")
    .select("id, slug, name, created_at")
    .like("slug", "e2e-%");
  if (error) return { orgs: 0, users: 0, problems: [`organizations: ${error.message}`] };

  const isStaleE2E = (o: { slug: string; name: string; created_at: string }) =>
    E2E_SLUG_RE.test(o.slug) &&
    o.name.startsWith(E2E_ORG_NAME_PREFIX) &&
    Date.parse(o.created_at) < cutoff;
  const stale = (orgs ?? []).filter(isStaleE2E);
  const keep = new Set((orgs ?? []).filter((o) => !isStaleE2E(o)).map((o) => o.slug));

  let authUsers: AuthUserLite[] = [];
  try {
    authUsers = await listAllAuthUsers(admin);
  } catch (err) {
    return { orgs: 0, users: 0, problems: [String(err)] };
  }

  for (const org of stale) problems.push(...(await deleteE2EOrg(admin, org, { authUsers })));

  const staleSlugs = new Set(stale.map((o) => o.slug));
  const orphans = authUsers
    .filter((u) => {
      const slug = e2eSlugOfEmail(u.email);
      return (
        slug !== null &&
        !keep.has(slug) &&
        !staleSlugs.has(slug) &&
        Date.parse(u.created_at) < cutoff
      );
    })
    .map((u) => u.id);
  const notDeleted = await deleteAuthUsers(admin.auth.admin, orphans);
  if (notDeleted.length) problems.push(`yetim auth.users o'chirilmadi: ${notDeleted.join(", ")}`);

  return { orgs: stale.length, users: orphans.length - notDeleted.length, problems };
}
