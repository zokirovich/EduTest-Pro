#!/usr/bin/env node
/* eslint-disable no-console -- CLI skript: natijani terminalga chiqaradi */
/**
 * Build tekshiruvi: maxfiy kalitlar brauzerga yuboriladigan fayllarga tushmaganini tekshiradi.
 *
 * Ishga tushirish (avval `npm run build`):
 *   npm run check:secrets
 *
 * Nima tekshiriladi:
 *   - .next/static/**            — brauzer yuklab oladigan JS/CSS (client bundle);
 *   - .next/server/app/**.html, .rsc, .body — oldindan tayyorlangan sahifalar va RSC javoblari;
 *   - .next/server/pages/**.html.
 * Nima qidiriladi:
 *   1. Maxfiy env qiymatlari (SUPABASE_SERVICE_ROLE_KEY, UPSTASH_REDIS_REST_TOKEN, OCR_SPACE_API_KEY);
 *   2. Har qanday JWT, ichida "role": "service_role" bo'lsa (kalit boshqa nom bilan kirib qolsa ham);
 *   3. Supabase'ning yangi formatdagi maxfiy kaliti (`sb_secret_...`).
 *
 * Qiymatlar process.env dan, bo'lmasa .env.local dan olinadi. Hech qachon ekranga chiqarilmaydi —
 * faqat qaysi kalit qaysi faylda topilgani yoziladi. Topilsa — chiqish kodi 1 (CI to'xtaydi).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

export const SECRET_ENV_NAMES = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "UPSTASH_REDIS_REST_TOKEN",
  "OCR_SPACE_API_KEY",
];

/** Bundan qisqa qiymat tekshirilmaydi (tasodifiy moslik ko'p bo'ladi). */
const MIN_SECRET_LENGTH = 12;

const JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const SB_SECRET_RE = /sb_secret_[A-Za-z0-9_-]{8,}/;

/** `.env` faylidan oddiy KEY=VALUE juftlarini o'qiydi (izoh va bo'sh qatorlar tashlanadi). */
export function parseDotenv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let value = m[2];
    const quoted = /^(['"])(.*)\1$/.exec(value);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, "");
    out[m[1]] = value;
  }
  return out;
}

/** Tekshiriladigan maxfiy qiymatlar: { name, value }[] (qisqa/bo'shlari tashlanadi). */
export function collectSecrets(env) {
  return SECRET_ENV_NAMES.map((name) => ({ name, value: (env[name] ?? "").trim() })).filter(
    (s) => s.value.length >= MIN_SECRET_LENGTH,
  );
}

function jwtRole(token) {
  try {
    const payload = token.split(".")[1];
    const json = Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString(
      "utf8",
    );
    const role = JSON.parse(json)?.role;
    return typeof role === "string" ? role : null;
  } catch {
    return null;
  }
}

/** Bitta fayl matnida topilgan muammolar ro'yxati (qiymatsiz, faqat nomlar). */
export function scanText(text, secrets) {
  const problems = [];
  for (const s of secrets) {
    if (text.includes(s.value)) problems.push(`${s.name} qiymati`);
  }
  for (const m of text.matchAll(JWT_RE)) {
    if (jwtRole(m[0]) === "service_role") {
      problems.push("service_role JWT");
      break;
    }
  }
  if (SB_SECRET_RE.test(text)) problems.push("sb_secret_ kalit");
  return problems;
}

const SCANNED_EXT = [
  ".js",
  ".mjs",
  ".cjs",
  ".css",
  ".map",
  ".json",
  ".html",
  ".rsc",
  ".body",
  ".txt",
];

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

/** Tekshiriladigan fayllar: client bundle + oldindan tayyorlangan HTML/RSC. */
export function publicFiles(nextDir) {
  const files = [];
  const staticDir = join(nextDir, "static");
  if (existsSync(staticDir)) {
    for (const f of walk(staticDir)) if (SCANNED_EXT.some((e) => f.endsWith(e))) files.push(f);
  }
  for (const sub of ["server/app", "server/pages"]) {
    const dir = join(nextDir, sub);
    if (!existsSync(dir)) continue;
    for (const f of walk(dir)) {
      if (f.endsWith(".html") || f.endsWith(".rsc") || f.endsWith(".body")) files.push(f);
    }
  }
  return files;
}

export function scanBuild(nextDir, secrets) {
  const findings = [];
  let bytes = 0;
  const files = publicFiles(nextDir);
  for (const file of files) {
    if (statSync(file).size > 50 * 1024 * 1024) continue;
    const text = readFileSync(file, "utf8");
    bytes += text.length;
    for (const problem of scanText(text, secrets)) findings.push({ file, problem });
  }
  return { files: files.length, bytes, findings };
}

function main() {
  const root = process.cwd();
  const nextDir = join(root, ".next");
  if (!existsSync(join(nextDir, "static"))) {
    console.error("❌ .next/static topilmadi. Avval build qiling:  npm run build");
    process.exit(1);
  }

  const env = { ...process.env };
  const envFile = join(root, ".env.local");
  if (existsSync(envFile)) {
    for (const [k, v] of Object.entries(parseDotenv(readFileSync(envFile, "utf8")))) env[k] ??= v;
  }
  const secrets = collectSecrets(env);
  if (!secrets.some((s) => s.name === "SUPABASE_SERVICE_ROLE_KEY")) {
    console.error(
      "❌ SUPABASE_SERVICE_ROLE_KEY topilmadi (process.env yoki .env.local) — tekshirib bo'lmaydi.",
    );
    process.exit(1);
  }

  const { files, bytes, findings } = scanBuild(nextDir, secrets);
  const names = secrets.map((s) => s.name).join(", ");
  if (findings.length > 0) {
    console.error(
      `❌ Maxfiy ma'lumot brauzerga yuboriladigan fayllarda topildi (${findings.length}):`,
    );
    for (const f of findings) console.error(`   • ${relative(root, f.file)} — ${f.problem}`);
    console.error("   Kalitni darhol Supabase'da almashtiring (rotate) va sababini tuzating.");
    process.exit(1);
  }
  console.log(
    `✅ Maxfiy kalit topilmadi: ${files} ta fayl (${(bytes / 1024 / 1024).toFixed(1)} MB) tekshirildi.`,
  );
  console.log(`   Tekshirilgan qiymatlar: ${names}; service_role JWT; sb_secret_ kalitlar.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
