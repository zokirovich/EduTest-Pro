import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { parseCsv, toCsv } from "./csv";
import { escapeFormula, safeCell } from "./sanitize";
import { readXlsx, SpreadsheetError, writeXlsx } from "./xlsx";

describe("formula-injection himoyasi", () => {
  it("= + - @ TAB CR bilan boshlanganlarga apostrof qo'yiladi", () => {
    for (const bad of [
      "=1+1",
      "+998901234567",
      "-2+3",
      "@SUM(A1)",
      "\t=1",
      "\r=1",
      '=HYPERLINK("http://x","y")',
    ]) {
      expect(escapeFormula(bad)).toBe(`'${bad}`);
    }
  });

  it("oddiy matn o'zgarmaydi", () => {
    for (const ok of ["Karimova Madina", "7-A", "a=b", "ali.valiyev", "O'g'il", ""]) {
      expect(escapeFormula(ok)).toBe(ok);
    }
  });

  it("son o'zgarmaydi, null/undefined/NaN — bo'sh", () => {
    expect(safeCell(42)).toBe(42);
    expect(safeCell(-5)).toBe(-5);
    expect(safeCell(null)).toBe("");
    expect(safeCell(undefined)).toBe("");
    expect(safeCell(Number.NaN)).toBe("");
  });
});

describe("CSV", () => {
  it("qo'shtirnoq, ichki vergul, qator o'tishi va qochirilgan qo'shtirnoq", () => {
    const rows = parseCsv(
      'Familiya,Ism\r\n"Valiyev, kichik","Ali ""Bek"""\r\n"Ko\'p\nqatorli",X\r\n',
    );
    expect(rows).toEqual([
      ["Familiya", "Ism"],
      ["Valiyev, kichik", 'Ali "Bek"'],
      ["Ko'p\nqatorli", "X"],
    ]);
  });

  it("BOM olib tashlanadi va nuqtali vergul avtomatik aniqlanadi (Excel)", () => {
    expect(parseCsv("\uFEFFFamiliya;Ism;Login;Sinf\nKarimova;Madina;m.k;7-A")).toEqual([
      ["Familiya", "Ism", "Login", "Sinf"],
      ["Karimova", "Madina", "m.k", "7-A"],
    ]);
  });

  it("oxirgi qatorda yangi qator bo'lmasa ham o'qiladi", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("toCsv: BOM, CRLF, formula himoyasi va kerakli joyda qo'shtirnoq", () => {
    const out = toCsv([
      ["Ism", "Izoh"],
      ["=cmd|' /C calc'!A0", 'a,"b"'],
      [7, null],
    ]);
    expect(out.startsWith("\uFEFF")).toBe(true);
    expect(out).toContain("\r\n");
    expect(out).toContain(`'=cmd|' /C calc'!A0`);
    expect(out).toContain('"a,""b"""');
    // Qayta o'qilganda qiymatlar saqlanadi (formula esa matnga aylangan)
    expect(parseCsv(out)).toEqual([
      ["Ism", "Izoh"],
      ["'=cmd|' /C calc'!A0", 'a,"b"'],
      ["7", ""],
    ]);
  });
});

describe("XLSX", () => {
  it("yozish → o'qish: o'zbek harflari, son, bo'sh katak, maxsus belgilar", async () => {
    const bytes = await writeXlsx([
      {
        name: "O'quvchilar",
        header: true,
        rows: [
          ["Familiya", "Ism", "Login", "Sinf"],
          ["G'ulomova", "Shahnoza", "sh.g", "7-A"],
          ["Ergashev", "", 'e<&>"', 12],
        ],
      },
    ]);
    expect(bytes.length).toBeGreaterThanOrEqual(500);
    const rows = await readXlsx(bytes);
    expect(rows).toEqual([
      ["Familiya", "Ism", "Login", "Sinf"],
      ["G'ulomova", "Shahnoza", "sh.g", "7-A"],
      ["Ergashev", "", 'e<&>"', "12"],
    ]);
  });

  it("formula yozilmaydi: '=' bilan boshlangan qiymat matn sifatida (apostrof bilan) saqlanadi", async () => {
    const bytes = await writeXlsx([{ name: "S", rows: [["=1+1", "@x", "+1"]] }]);
    const zip = await JSZip.loadAsync(bytes);
    const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    expect(sheet.includes("<f>")).toBe(false);
    expect(await readXlsx(bytes)).toEqual([["'=1+1", "'@x", "'+1"]]);
  });

  it("Excel'ning sharedStrings, rich text, bo'sh qator va bo'sh joy tashlangan kataklarini o'qiydi", async () => {
    const zip = new JSZip();
    zip.file(
      "xl/workbook.xml",
      '<workbook xmlns:r="r"><sheets><sheet name="Varaq" sheetId="1" r:id="rId7"/></sheets></workbook>',
    );
    zip.file(
      "xl/_rels/workbook.xml.rels",
      '<Relationships><Relationship Id="rId7" Type="ws" Target="worksheets/boshqa.xml"/></Relationships>',
    );
    zip.file(
      "xl/sharedStrings.xml",
      '<sst><si><t>Familiya</t></si><si><r><t>Ka</t></r><r><t xml:space="preserve">rimova</t></r></si><si/><si><t>O&apos;g&apos;il &amp; qiz</t></si></sst>',
    );
    zip.file(
      "xl/worksheets/boshqa.xml",
      "<worksheet><sheetData>" +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>3</v></c></row>' +
        '<row r="2"/>' +
        '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3"><f>1+1</f><v>2</v></c><c r="D3" t="b"><v>1</v></c></row>' +
        "</sheetData></worksheet>",
    );
    const rows = await readXlsx(await zip.generateAsync({ type: "uint8array" }));
    expect(rows).toEqual([["Familiya", "", "O'g'il & qiz"], [], ["Karimova", "2", "", "TRUE"]]);
  });

  it("xlsx bo'lmagan fayl — tushunarli xato", async () => {
    let err: unknown;
    try {
      await readXlsx(new TextEncoder().encode("bu zip emas"));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(SpreadsheetError);
    expect((err as SpreadsheetError).reason).toBe("INVALID_FILE");
  });

  it("juda katta ichki fayl (zip bomb) ochilmaydi", async () => {
    const zip = new JSZip();
    zip.file(
      "xl/workbook.xml",
      '<workbook><sheets><sheet name="a" sheetId="1"/></sheets></workbook>',
    );
    zip.file("xl/worksheets/sheet1.xml", "<a>" + "0".repeat(21 * 1024 * 1024) + "</a>");
    const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    expect(bytes.length).toBeLessThan(1024 * 1024); // siqilganda kichik
    let err: unknown;
    try {
      await readXlsx(bytes);
    } catch (e) {
      err = e;
    }
    expect((err as SpreadsheetError).reason).toBe("TOO_LARGE");
  });
});
