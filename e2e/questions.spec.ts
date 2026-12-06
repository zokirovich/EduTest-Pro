import { writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { writeXlsx } from "../lib/spreadsheet/xlsx";
import { adminClient, loadState, type E2EState } from "./support/fixture-data";
import { login } from "./support/helpers";

/**
 * 5-bosqich: test banki va fayldan import.
 *  - bank CRUD, savolni qo'lda yaratish/tahrirlash (MCQ va T/F), takroriy savol rad etiladi;
 *  - 100 savollik namuna (TXT) import → preview → bankka atomik yozish;
 *  - xatoli fayl: xatolar alohida panelda, preview'da tahrirlab tuzatish, faqat to'g'rilari qo'shiladi;
 *  - XLSX: bankdagi takrorlar aniqlanadi; noodatiy sarlavhalar uchun ustun xaritasi;
 *  - DOCX (Word avtomatik raqamlashi) — 100 savol; skanerlangan PDF → "OCR kerak"; soxta fayl rad etiladi;
 *  - ommaviy amallar; audit log.
 */
// Kompyuter sekin bo'lsa ham (dev rejim, birinchi kompilyatsiya) yetarli vaqt
test.describe.configure({ mode: "serial", timeout: 300_000 });

const SAMPLES = path.join(process.cwd(), "samples");
let s: E2EState;
let bankUrl = "";

test.beforeAll(() => {
  s = loadState();
});

async function asTeacher(page: Page) {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
}

/** Forma React ishga tushgunicha bloklangan — tayyor bo'lishini kutamiz. */
async function ready(page: Page, testId: string) {
  await expect(page.getByTestId(testId)).toHaveAttribute("data-ready", "true");
}

/** "Yangi savol" sahifasiga o'tib, eski sahifadagi filtrlar bilan adashmaslik uchun yangi formani kutadi. */
async function openNewQuestion(page: Page) {
  await page.getByTestId("question-new").click();
  await expect(page).toHaveURL(/\/questions\/new$/);
  await ready(page, "question-editor");
}

/** Faylni yuklab, preview sahifasiga o'tishni kutadi. */
async function upload(page: Page, file: string) {
  await page.goto(`${bankUrl}/import`);
  await ready(page, "import-start");
  await page.getByTestId("question-file").setInputFiles(file);
  await page.getByTestId("question-upload").click();
  await expect(page).toHaveURL(/\/import\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByTestId("import-review")).toBeVisible();
  await ready(page, "import-review");
}

test("bank yaratiladi; savol qo'lda qo'shiladi, takror rad etiladi, tahrirlanadi; T/F savol", async ({
  page,
}) => {
  await asTeacher(page);
  await page.goto("/teacher/banks");
  await page.getByTestId("bank-new").click();
  await page.getByLabel("Bank nomi").fill("E2E Matematika");
  await page.getByLabel("Fan", { exact: true }).fill("Matematika");
  await page.getByTestId("bank-submit").click();
  await expect(page).toHaveURL(/\/teacher\/banks\/[0-9a-f-]{36}\?saved=created$/);
  await expect(page.getByTestId("bank-title")).toContainText("E2E Matematika");
  bankUrl = page
    .url()
    .replace(/\?.*$/, "")
    .replace(/^https?:\/\/[^/]+/, "");

  // MCQ
  await openNewQuestion(page);
  await page
    .getByLabel("Savol matni")
    .fill("Teng tomonli uchburchakning nechta o'q simmetriyasi bor?");
  for (const [l, v] of [
    ["A", "1"],
    ["B", "3"],
    ["C", "2"],
    ["D", "0"],
  ])
    await page.getByLabel(`${l} variant`).fill(v!);
  await page.getByLabel("To'g'ri javob: B").check({ force: true });
  await page.getByLabel("Mavzu", { exact: true }).fill("Geometriya");
  await page.getByTestId("question-editor-save").click();
  await expect(page).toHaveURL(/saved=question_created/);
  await expect(page.getByTestId("question-row")).toHaveCount(1);
  await expect(page.getByTestId("question-row")).toContainText("o'q simmetriyasi");

  // Takror (katta harf va bo'sh joylar boshqacha) — rad etiladi
  await openNewQuestion(page);
  await page
    .getByLabel("Savol matni")
    .fill("  TENG tomonli uchburchakning   nechta o'q simmetriyasi bor?");
  await page.getByLabel("A variant").fill("x");
  await page.getByLabel("B variant").fill("y");
  await page.getByLabel("C variant").fill("z");
  await page.getByLabel("D variant").fill("w");
  await page.getByLabel("To'g'ri javob: A").check({ force: true });
  await page.getByTestId("question-editor-save").click();
  await expect(page.getByTestId("question-editor").getByRole("alert").first()).toContainText(
    "allaqachon bor",
  );

  // Tahrirlash: qiyinlik
  await page.goto(bankUrl);
  await page.getByTestId("question-row").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/questions\/[0-9a-f-]{36}$/);
  await ready(page, "question-editor");
  await page.getByLabel("Qiyinlik").selectOption("hard");
  await expect(page.getByLabel("Qiyinlik")).toHaveValue("hard");
  await page.getByTestId("question-editor-save").click();
  await expect(page).toHaveURL(/saved=question_saved/);
  await expect(page.getByTestId("question-row")).toContainText("Qiyin");

  // To'g'ri / Noto'g'ri
  await openNewQuestion(page);
  await page.getByLabel("Savol turi").selectOption("true_false");
  await expect(page.getByLabel("A variant")).toHaveValue("To'g'ri");
  await page.getByLabel("Savol matni").fill("Kvadratning diagonallari teng.");
  await page.getByLabel("To'g'ri javob: A").check({ force: true });
  await page.getByTestId("question-editor-save").click();
  await expect(page).toHaveURL(/saved=question_created/);
  await expect(page.getByTestId("question-row")).toHaveCount(2);
  await expect(page.getByTestId("question-row").filter({ hasText: "diagonallari" })).toContainText(
    "T/F",
  );
});

test("100 savollik TXT namunasi: preview (100 ta to'g'ri) → bankka qo'shiladi", async ({
  page,
}) => {
  await asTeacher(page);
  await upload(page, path.join(SAMPLES, "savollar-100.txt"));
  await expect(page.getByTestId("import-phase")).toHaveText("Tekshirishga tayyor");
  await expect(page.getByTestId("import-summary")).toHaveText(
    "Jami 100: 100 ta to'g'ri, 0 ta ogohlantirish, 0 ta xato",
  );
  await expect(page.getByTestId("errors-panel")).toHaveCount(0);
  await expect(page.getByTestId("import-item")).toHaveCount(50); // sahifalab ko'rsatiladi
  await page.getByTestId("items-next").click();
  await expect(page.getByTestId("import-item").last()).toContainText("0 ga bo'lish mumkin.");

  await page.getByTestId("import-commit").click();
  await expect(page.getByTestId("import-committed")).toContainText(
    "100 ta savol bankka qo'shildi. 0 tasi o'tkazib yuborildi.",
  );

  await page.goto(bankUrl);
  await expect(page.getByTestId("pagination-summary")).toContainText("jami 102");
  await page.getByLabel("Mavzu", { exact: true }).selectOption("Foiz");
  await page.getByRole("button", { name: "Filtrlash" }).click();
  await expect(page.getByTestId("pagination-summary")).toContainText("jami 15");
});

test("xatoli fayl: xatolar alohida panelda; preview'da tuzatiladi; faqat to'g'rilari qo'shiladi", async ({
  page,
}) => {
  await asTeacher(page);
  await upload(page, path.join(SAMPLES, "xatoli-namuna.txt"));
  await expect(page.getByTestId("import-summary")).toHaveText(
    "Jami 11: 2 ta to'g'ri, 2 ta ogohlantirish, 7 ta xato",
  );

  const panel = page.getByTestId("errors-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("error-row")).toHaveCount(7);
  // Savol raqami birinchi katakda aynan teng bo'lishi kerak ("2-savol" ≠ "12-savol")
  const errorRow = (n: number) =>
    panel
      .getByTestId("error-row")
      .filter({ has: page.getByRole("cell", { name: `${n}-savol`, exact: true }) });
  await expect(errorRow(2)).toContainText("To'g'ri javob topilmadi");
  await expect(errorRow(3)).toContainText("Variant yetishmaydi");
  await expect(errorRow(4)).toContainText("(E) variantlar orasida yo'q");
  await expect(errorRow(5)).toContainText("Takroriy savol: 1-savol bilan bir xil");
  await expect(errorRow(6)).toContainText("Bir nechta to'g'ri javob");

  // 2-savolni preview'da tuzatamiz: to'g'ri javobni belgilaymiz
  await page.getByTestId("filter-error").click();
  const item = page.getByTestId("import-item").filter({ hasText: "To'g'ri javobi ko'rsatilmagan" });
  await item.getByTestId("item-edit").click();
  // Tahrirlashda savol matni maydonga o'tadi — muharrirni o'z testId'si bilan olamiz
  const editor = page.getByTestId("item-editor-2");
  await ready(page, "item-editor-2");
  await editor.getByLabel("To'g'ri javob: A").check({ force: true });
  await page.getByTestId("item-editor-2-save").click();
  await expect(page.getByTestId("import-summary")).toHaveText(
    "Jami 11: 3 ta to'g'ri, 2 ta ogohlantirish, 6 ta xato",
  );
  await expect(panel.getByTestId("error-row")).toHaveCount(6);

  await page.getByTestId("import-commit").click();
  await expect(page.getByTestId("import-committed")).toContainText(
    "5 ta savol bankka qo'shildi. 6 tasi o'tkazib yuborildi.",
  );
});

test("XLSX: bankdagi takrorlar aniqlanadi; noodatiy sarlavhalar — ustun xaritasi orqali", async ({
  page,
}, testInfo) => {
  await asTeacher(page);
  await upload(page, path.join(SAMPLES, "savollar-100.xlsx"));
  await expect(page.getByTestId("import-summary")).toHaveText(
    "Jami 100: 0 ta to'g'ri, 0 ta ogohlantirish, 100 ta xato",
  );
  await expect(page.getByTestId("errors-panel")).toContainText("bankda allaqachon bor");
  await expect(page.getByTestId("import-commit")).toBeDisabled();
  await page.getByTestId("import-cancel").click();
  await expect(page).toHaveURL(new RegExp(`${bankUrl}$`));

  const file = testInfo.outputPath("noodatiy-ustunlar.xlsx");
  writeFileSync(
    file,
    await writeXlsx([
      {
        name: "Test",
        rows: [
          ["Nr", "Matn", "V1", "V2", "V3", "Kalit"],
          [
            "1",
            "Romb diagonallari qanday kesishadi?",
            "Parallel",
            "Perpendikulyar",
            "Kesishmaydi",
            "B",
          ],
          ["2", "Kubning hajmi formulasi?", "a²", "a³", "6a²", "b"],
          ["3", "Doira yuzi formulasi?", "πr²", "2πr", "πd", "A"],
        ],
      },
    ]),
  );
  await upload(page, file);
  const mapping = page.getByTestId("mapping-editor");
  await expect(mapping).toBeVisible();
  // "Matn" va "Kalit" avtomatik topiladi, V1/V2/V3 — yo'q: foydalanuvchi tanlaydi
  await expect(page.getByTestId("mapping-problems")).toContainText("A variant");
  await page.getByTestId("map-text").selectOption({ label: "2-ustun: Matn" });
  await page.getByTestId("map-optionA").selectOption({ label: "3-ustun: V1" });
  await page.getByTestId("map-optionB").selectOption({ label: "4-ustun: V2" });
  await page.getByTestId("map-optionC").selectOption({ label: "5-ustun: V3" });
  await page.getByTestId("map-answer").selectOption({ label: "6-ustun: Kalit" });
  await page.getByTestId("mapping-apply").click();
  await expect(page.getByTestId("import-summary")).toHaveText(
    "Jami 3: 3 ta to'g'ri, 0 ta ogohlantirish, 0 ta xato",
  );
  await page.getByTestId("import-commit").click();
  await expect(page.getByTestId("import-committed")).toContainText("3 ta savol bankka qo'shildi.");
});

test("DOCX (Word avtomatik raqamlashi): 100 savol yangi bankka; skaner PDF → OCR kerak; soxta fayl rad etiladi", async ({
  page,
}, testInfo) => {
  await asTeacher(page);
  const firstBank = bankUrl;
  await page.goto("/teacher/banks/new");
  await page.getByLabel("Bank nomi").fill("E2E Word bank");
  await page.getByTestId("bank-submit").click();
  await expect(page).toHaveURL(/saved=created/);
  bankUrl = page
    .url()
    .replace(/\?.*$/, "")
    .replace(/^https?:\/\/[^/]+/, "");

  await upload(page, path.join(SAMPLES, "savollar-100.docx"));
  await expect(page.getByTestId("import-summary")).toHaveText(
    "Jami 100: 100 ta to'g'ri, 0 ta ogohlantirish, 0 ta xato",
  );
  await page.getByTestId("import-commit").click();
  await expect(page.getByTestId("import-committed")).toContainText(
    "100 ta savol bankka qo'shildi.",
  );

  // Skanerlangan PDF — matn qatlami yo'q
  await upload(page, path.join(SAMPLES, "skaner-namuna.pdf"));
  await expect(page.getByTestId("ocr-required")).toBeVisible();
  await expect(page.getByTestId("import-phase")).toHaveText("OCR kerak");
  await expect(
    page.getByTestId("ocr-start").or(page.getByTestId("ocr-not-configured")),
  ).toBeVisible();

  // Kengaytmasi .docx, mazmuni oddiy matn — magic bytes tekshiruvi rad etadi
  const fake = testInfo.outputPath("soxta.docx");
  writeFileSync(fake, "1. Bu aslida matn fayl\nA) a\nB) b\nJavob: A\n");
  await upload(page, fake);
  await expect(page.getByTestId("import-failed")).toContainText(".docx formatida emas");
  bankUrl = firstBank;
});

test("ommaviy amallar: qiyinlikni o'zgartirish va o'chirish", async ({ page }) => {
  await asTeacher(page);
  await page.goto(bankUrl);
  await expect(page.getByTestId("pagination-summary")).toContainText("jami 110");
  await ready(page, "questions-panel");
  const rows = page.getByTestId("question-row");
  for (const i of [0, 1, 2]) await rows.nth(i).getByRole("checkbox").check();
  await expect(page.getByTestId("bulk-count")).toHaveText("3 ta tanlandi");
  await page.getByTestId("bulk-apply").click(); // standart: qiyinlik → Qiyin
  await expect(page.getByTestId("bulk-result")).toHaveText("3 ta savol yangilandi");

  for (const i of [0, 1]) await rows.nth(i).getByRole("checkbox").check();
  await page.getByLabel("Amal", { exact: true }).selectOption("delete");
  await page.getByTestId("bulk-delete").click();
  await page.getByTestId("bulk-delete-confirm").click();
  await expect(page.getByTestId("bulk-result")).toHaveText("2 ta savol o'chirildi");
  await expect(page.getByTestId("pagination-summary")).toContainText("jami 108");
});

test("o'quvchi banklarni ocha olmaydi; amallar audit logda (to'g'ri javobsiz)", async ({
  browser,
}) => {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await login(p, s.student.login, s.student.password, s.orgSlug);
  // Kirish tugashini kutamiz — aks holda keyingi goto kirish so'rovini yarmida uzib qo'yadi
  await expect(p).toHaveURL(/\/student$/);
  await p.goto(bankUrl);
  await expect(p).toHaveURL(/\/student$/);
  await expect(p.getByTestId("bank-title")).toHaveCount(0);
  await p.goto(`${bankUrl}/import`);
  await expect(p).toHaveURL(/\/student$/);
  await ctx.close();

  const admin = adminClient();
  const { data } = await admin
    .from("audit_logs")
    .select("action, status, metadata")
    .eq("organization_id", s.orgId)
    .eq("status", "success");
  const actions = new Set((data ?? []).map((r) => r.action));
  for (const a of [
    "bank.create",
    "question.save",
    "questions.import_create",
    "questions.import_process",
    "questions.import_item",
    "questions.import_remap",
    "questions.import_commit",
    "questions.import_cancel",
    "questions.bulk",
  ]) {
    expect(actions.has(a), `audit: ${a}`).toBe(true);
  }
  const saves = (data ?? []).filter((r) => r.action === "question.save");
  for (const r of saves) expect(Object.keys(r.metadata as object)).not.toContain("correct");
  const commits = (data ?? [])
    .filter((r) => r.action === "questions.import_commit")
    .map((r) => (r.metadata as { imported: number }).imported);
  expect(commits.sort((a, b) => a - b)).toEqual([3, 5, 100, 100]);
});
