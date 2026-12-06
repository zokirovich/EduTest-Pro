import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { writeXlsx } from "@/lib/spreadsheet/xlsx";

import { extractDocxText } from "./docx-text";
import { checkDeclaredFile, checkFileContent, decodeText, kindFromName } from "./file-check";
import { questionTextHash } from "./hash";
import { normalizeForHash } from "./normalize";
import { parseImportFile } from "./parse-file";
import { autoMapColumns, mappingProblems, parseQuestionTable } from "./table-parser";

const enc = (s: string) => new TextEncoder().encode(s);

describe("fayl tekshiruvi", () => {
  it("kengaytma va e'lon qilingan MIME", () => {
    expect(kindFromName("Test.DOCX")).toBe("docx");
    expect(kindFromName("savollar.doc")).toBe(null);
    expect(checkDeclaredFile({ name: "a.exe", size: 10, mime: "" }).ok).toBe(false);
    expect(checkDeclaredFile({ name: "a.pdf", size: 10, mime: "image/png" }).ok).toBe(false);
    expect(
      checkDeclaredFile({ name: "a.csv", size: 10, mime: "application/vnd.ms-excel" }).ok,
    ).toBe(true);
    const big = checkDeclaredFile({
      name: "a.txt",
      size: 10 * 1024 * 1024 + 1,
      mime: "text/plain",
    });
    expect(big.ok === false && big.error).toContain("10 MB");
  });

  it("magic bytes: .docx deb nomlangan PDF / EXE / eski .doc rad etiladi", async () => {
    expect((await checkFileContent("docx", enc("%PDF-1.7 ..."))).ok).toBe(false);
    expect((await checkFileContent("pdf", enc("MZ\u0090\u0000"))).ok).toBe(false);
    const oldDoc = await checkFileContent(
      "docx",
      new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]),
    );
    expect(oldDoc.ok === false && oldDoc.error).toContain(".doc");
    expect((await checkFileContent("pdf", enc("%PDF-1.4\n"))).ok).toBe(true);
  });

  it("XLSX'ni DOCX deb yuborish (ikkalasi ham ZIP) aniqlanadi", async () => {
    const xlsx = await writeXlsx([{ name: "S", rows: [["a"]] }]);
    const r = await checkFileContent("docx", xlsx);
    expect(r.ok === false && r.error).toContain("word/document.xml");
    expect((await checkFileContent("xlsx", xlsx)).ok).toBe(true);
  });

  it("txt ichida ikkilik ma'lumot (NUL) rad etiladi; UTF-8, BOM, UTF-16, Windows-1251 o'qiladi", async () => {
    expect((await checkFileContent("txt", new Uint8Array([65, 0, 66]))).ok).toBe(false);
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...enc("Oʻzbek")]))).toBe("Oʻzbek");
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]))).toBe("AB");
    expect(decodeText(new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]))).toBe("Привет"); // cp1251
  });
});

describe("hash", () => {
  it("normallashtirish: harf registri, apostrof, bo'sh joylar", () => {
    expect(normalizeForHash("  Oʻzbekiston\u00A0 POYTAXTI ‘nima’? ")).toBe(
      "o'zbekiston poytaxti 'nima'?",
    );
    expect(questionTextHash("O‘zbek  tili")).toBe(questionTextHash("o'zbek tili"));
    expect(questionTextHash("a")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("jadval (CSV/XLSX) va ustun xaritasi", () => {
  const header = ["Savol", "A", "B", "C", "D", "Javob", "Mavzu", "Qiyinlik", "Ball"];

  it("sarlavha bo'yicha avtomatik xarita (o'zbek/ingliz/rus, tartib ixtiyoriy)", () => {
    const m = autoMapColumns(["Question", "Option A", "Option B", "Correct answer", "Тема"]);
    expect([m.text, m.optionA, m.optionB, m.answer, m.topic, m.optionC]).toEqual([
      0,
      1,
      2,
      3,
      4,
      null,
    ]);
    expect(mappingProblems(m)).toEqual([]);
    expect(mappingProblems(autoMapColumns(["X", "Y"]))).toHaveLength(3);
  });

  it("qatorlar → savollar: javob harf/matn/raqam, T/F, bo'sh oxirgi variantlar", () => {
    const table = [
      header,
      ["2+2?", "3", "4", "5", "", "B", "Qo'shish", "oson", "1"],
      ["Yer yumaloq", "To'g'ri", "Noto'g'ri", "", "", "To'g'ri", "", "", ""],
      ["Poytaxt?", "Buxoro", "Toshkent", "", "", "Toshkent", "", "qiyin", "2"],
      ["", "", "", "", "", "", "", "", ""],
      ["Javobsiz?", "a", "b", "", "", "", "", "", ""],
    ];
    const qs = parseQuestionTable(table, autoMapColumns(header));
    expect(qs.map((q) => [q.source, q.type, q.options.length, q.correct])).toEqual([
      ["2-qator", "mcq", 3, 1],
      ["3-qator", "true_false", 2, 0],
      ["4-qator", "mcq", 2, 1],
      ["6-qator", "mcq", 2, null],
    ]);
    expect(qs[0]!.difficulty).toBe("easy");
    expect(qs[2]!.points).toBe(2);
  });

  it("foydalanuvchi xaritasi (sarlavha nomlari noodatiy)", () => {
    const table = [
      ["Nr", "Matn", "V1", "V2", "V3", "Kalit"],
      ["1", "S?", "x", "y", "z", "c"],
    ];
    const auto = autoMapColumns(table[0]!);
    expect(mappingProblems(auto).length).toBeGreaterThan(0);
    const custom = { ...auto, text: 1, optionA: 2, optionB: 3, optionC: 4, answer: 5 };
    const [q] = parseQuestionTable(table, custom);
    expect([q!.text, q!.options, q!.correct]).toEqual(["S?", ["x", "y", "z"], 2]);
  });

  it("CSV (nuqtali vergul, BOM) va XLSX fayl orqali", async () => {
    const csv = enc("\uFEFFSavol;A;B;Javob\nS1?;x;y;A\nS2?;x;y;B\n");
    const r1 = await parseImportFile("csv", csv);
    expect(r1.mode === "table" && r1.drafts.map((d) => d.correct)).toEqual([0, 1]);

    const xlsx = await writeXlsx([
      {
        name: "S",
        rows: [
          ["Savol", "A", "B", "Javob"],
          ["S?", "x", "y", "b"],
        ],
      },
    ]);
    const r2 = await parseImportFile("xlsx", xlsx);
    expect(r2.mode === "table" && r2.drafts[0]!.correct).toBe(1);

    const bad = await parseImportFile("csv", enc("Nomi,Narxi\nx,1\n"));
    expect(bad.mode === "table" && bad.problems.length).toBeGreaterThan(0);
  });
});

/** Minimal DOCX: savollar Word avtomatik raqamlashi bilan (raqam/harf matnda YO'Q). */
async function makeDocx(): Promise<Uint8Array> {
  const zip = new JSZip();
  const p = (text: string, numId?: number, lvl = 0) =>
    `<w:p>${numId ? `<w:pPr><w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${numId}"/></w:numPr></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  zip.file(
    "word/document.xml",
    `<w:document xmlns:w="w"><w:body>` +
      p("Fizika testi") +
      p("Yorug&apos;lik tezligi?", 1) +
      p("300 000 km/s", 2) +
      p("150 km/s", 2) +
      p("To&apos;g&apos;ri javob: A") +
      p("Tovush vakuumda tarqaladi.", 1) +
      `<w:p><w:r><w:t>Javob:</w:t></w:r><w:r><w:tab/><w:t>Noto‘g‘ri</w:t></w:r></w:p>` +
      `</w:body></w:document>`,
  );
  zip.file(
    "word/numbering.xml",
    `<w:numbering xmlns:w="w">` +
      `<w:abstractNum w:abstractNumId="10"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>` +
      `<w:abstractNum w:abstractNumId="20"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/><w:lvlText w:val="%1)"/></w:lvl></w:abstractNum>` +
      `<w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="20"/></w:num>` +
      `</w:numbering>`,
  );
  return zip.generateAsync({ type: "uint8array" });
}

describe("DOCX", () => {
  it("Word avtomatik raqamlashi (1. / A)) tiklanadi va savollar ajratiladi", async () => {
    const bytes = await makeDocx();
    const text = await extractDocxText(bytes);
    expect(text).toContain("1. Yorug'lik tezligi?");
    expect(text).toContain("A) 300 000 km/s");
    expect(text).toContain("B) 150 km/s");
    expect(text).toContain("2. Tovush vakuumda tarqaladi.");

    const r = await parseImportFile("docx", bytes);
    expect(r.mode).toBe("text");
    if (r.mode === "text") {
      expect(r.drafts.map((d) => [d.number, d.type, d.correct])).toEqual([
        [1, "mcq", 0],
        [2, "true_false", 1],
      ]);
    }
  });
});

describe("PDF", () => {
  it("matn qatlami bor PDF o'qiladi; matnsiz (skaner) PDF → OCR kerak", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    const lines = [
      "1. Kvadratning nechta tomoni bor?",
      "A) 3",
      "B) 4",
      "C) 5",
      "Javob: B",
      "",
      "2. Uchburchak burchaklari yig'indisi?",
      "A) 180",
      "B) 360",
      "Javob: A",
    ];
    lines.forEach((l, i) => page.drawText(l, { x: 50, y: 800 - i * 20, size: 12, font }));
    const textPdf = await doc.save();
    const r = await parseImportFile("pdf", textPdf);
    expect(r.mode).toBe("text");
    if (r.mode === "text")
      expect(r.drafts.map((d) => [d.number, d.options.length, d.correct])).toEqual([
        [1, 3, 1],
        [2, 2, 0],
      ]);

    const scan = await PDFDocument.create();
    scan.addPage([595, 842]).drawRectangle({ x: 50, y: 50, width: 400, height: 600 });
    const s = await parseImportFile("pdf", await scan.save());
    expect(s).toEqual({ mode: "ocr_required", pages: 1 });
  });
});

describe("DOCX: raqamlash uslubda (List Number) — Word va python-docx shunday saqlaydi", () => {
  it("pStyle → styles.xml (basedOn meros bilan) → numbering.xml", async () => {
    const zip = new JSZip();
    const p = (text: string, style?: string) =>
      `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t>${text}</w:t></w:r></w:p>`;
    zip.file(
      "word/document.xml",
      `<w:document xmlns:w="w"><w:body>${p("Savol bir?", "Savol")}${p("A) x")}${p("B) y")}${p("Javob: B")}${p("Savol ikki?", "Savol")}${p("A) x")}${p("B) z")}${p("Javob: A")}</w:body></w:document>`,
    );
    zip.file(
      "word/styles.xml",
      `<w:styles xmlns:w="w">` +
        `<w:style w:type="paragraph" w:styleId="ListNumber"><w:pPr><w:numPr><w:numId w:val="7"/></w:numPr></w:pPr></w:style>` +
        `<w:style w:type="paragraph" w:styleId="Savol"><w:basedOn w:val="ListNumber"/></w:style>` +
        `</w:styles>`,
    );
    zip.file(
      "word/numbering.xml",
      `<w:numbering xmlns:w="w"><w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num></w:numbering>`,
    );
    const r = await parseImportFile("docx", await zip.generateAsync({ type: "uint8array" }));
    expect(r.mode === "text" && r.drafts.map((d) => [d.number, d.text, d.correct])).toEqual([
      [1, "Savol bir?", 1],
      [2, "Savol ikki?", 0],
    ]);
  });
});

describe("samples/ namuna fayllari", () => {
  it("TXT, CSV, XLSX, DOCX — har biri 100 ta xatosiz savol va mazmuni bir xil", async () => {
    const { readFileSync } = await import("node:fs");
    const { validateDrafts } = await import("./validate");
    const dir = new URL("../../../samples/", import.meta.url);
    const sigs: string[] = [];
    for (const [file, kind] of [
      ["savollar-100.txt", "txt"],
      ["savollar-100.csv", "csv"],
      ["savollar-100.xlsx", "xlsx"],
      ["savollar-100.docx", "docx"],
    ] as const) {
      const r = await parseImportFile(kind, new Uint8Array(readFileSync(new URL(file, dir))));
      if (r.mode === "ocr_required") throw new Error(file);
      const v = validateDrafts(r.drafts, {
        defaults: { subject: null, topic: null, difficulty: "medium", points: 1 },
        existingHashes: new Set(),
      });
      expect(v.length).toBe(100);
      expect(
        v
          .filter((x) => x.severity !== "ok")
          .map((x) => `${file} ${x.source}: ${x.issues[0]?.message}`),
      ).toEqual([]);
      sigs.push(
        v
          .map((x) => `${x.hash}:${x.payload.correct}:${x.payload.type}:${x.payload.topic}`)
          .join(","),
      );
    }
    expect(new Set(sigs).size).toBe(1);
  });
});

describe("OCR uchun PDF sahifalarini ajratish", () => {
  it("har sahifa alohida bitta sahifali PDF; chegaradan ko'p sahifa rad etiladi", async () => {
    const { splitPdfPages } = await import("./pdf-pages");
    const { extractPdfText } = await import("./pdf-text");
    const d = await PDFDocument.create();
    const f = await d.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= 3; i++)
      d.addPage([300, 300]).drawText(`Sahifa ${i} matni`, { x: 20, y: 150, font: f, size: 14 });
    const parts = await splitPdfPages(await d.save());
    expect(parts).toHaveLength(3);
    const texts = [];
    for (const p of parts) texts.push((await extractPdfText(p)).text.trim());
    expect(texts).toEqual(["Sahifa 1 matni", "Sahifa 2 matni", "Sahifa 3 matni"]);

    const many = await PDFDocument.create();
    for (let i = 0; i < 11; i++) many.addPage();
    let err: unknown;
    try {
      await splitPdfPages(await many.save());
    } catch (e) {
      err = e;
    }
    expect((err as Error).message).toContain("10 sahifa");
  });
});
