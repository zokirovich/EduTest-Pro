import { describe, expect, it } from "vitest";

import { parseQuestionsText, resolveAnswer } from "./text-parser";
import type { DraftQuestion } from "./types";
import { validateDrafts } from "./validate";

const defaults = { subject: null, topic: null, difficulty: "medium" as const, points: 1 };

function one(text: string): DraftQuestion {
  const qs = parseQuestionsText(text);
  expect(qs).toHaveLength(1);
  return qs[0]!;
}

function codes(text: string, existing: string[] = []): string[][] {
  return validateDrafts(parseQuestionsText(text), {
    defaults,
    existingHashes: new Set(existing),
  }).map((v) => v.issues.map((i) => i.code));
}

describe("matn parser: savol va variant ko'rinishlari", () => {
  it("1. klassik: '1.' savol, 'A)' variantlar, 'TO'G'RI JAVOB: B'", () => {
    const q = one("1. 2 + 2 nechiga teng?\nA) 3\nB) 4\nC) 5\nD) 6\nTO'G'RI JAVOB: B");
    expect(q.number).toBe(1);
    expect(q.text).toBe("2 + 2 nechiga teng?");
    expect(q.options).toEqual(["3", "4", "5", "6"]);
    expect(q.correct).toBe(1);
    expect(q.type).toBe("mcq");
  });

  it("2. '1)' raqam va 'A.' nuqtali variantlar", () => {
    const q = one("1) Poytaxt?\nA. Samarqand\nB. Toshkent\nC. Buxoro\nJavob: B");
    expect(q.options).toEqual(["Samarqand", "Toshkent", "Buxoro"]);
    expect(q.correct).toBe(1);
  });

  it("3. kichik harfli variantlar 'a)' va 'Answer: c'", () => {
    const q = one("1. Capital of France?\na) Berlin\nb) Madrid\nc) Paris\nd) Rome\nAnswer: c");
    expect(q.correct).toBe(2);
    expect(q.options[2]).toBe("Paris");
  });

  it("4. apostrof variantlari: To‘g‘ri javob (‘), Toʻgʻri javob (ʻ), To’g’ri (’), To`g`ri (`)", () => {
    for (const label of [
      "To‘g‘ri javob",
      "Toʻgʻri javob",
      "To’g’ri javob",
      "To`g`ri javob",
      "TO'G'RI JAVOB",
    ]) {
      const q = one(`1. Savol?\nA) bir\nB) ikki\n${label}: A`);
      expect(q.correct).toBe(0);
    }
  });

  it("5. javob har xil yozilishi: 'Javob - b', 'Javob=B', 'Correct: D', 'Ответ: Б'", () => {
    expect(one("1. S?\nA) x\nB) y\nJavob - b").correct).toBe(1);
    expect(one("1. S?\nA) x\nB) y\nJavob=B").correct).toBe(1);
    expect(one("1. S?\nA) x\nB) y\nC) z\nD) w\nCorrect: D").correct).toBe(3);
    expect(one("1. S?\nA) x\nB) y\nОтвет: Б").correct).toBe(1);
  });

  it("6. javob raqam yoki variant matni bilan: 'Javob: 3', 'Javob: Toshkent'", () => {
    expect(one("1. S?\nA) a\nB) b\nC) c\nJavob: 3").correct).toBe(2);
    expect(one("1. Poytaxt?\nA) Samarqand\nB) Toshkent\nJavob: toshkent").correct).toBe(1);
  });

  it("7. to'g'ri variant belgisi: '*B)', '+C)', 'D) ... *', 'A) ... (to'g'ri)'", () => {
    expect(one("1. S?\nA) x\n*B) y\nC) z").correct).toBe(1);
    expect(one("1. S?\nA) x\nB) y\n+C) z").correct).toBe(2);
    expect(one("1. S?\nA) x\nB) y\nC) z\nD) w *").correct).toBe(3);
    const q = one("1. S?\nA) Toshkent (to‘g‘ri)\nB) Buxoro");
    expect(q.correct).toBe(0);
    expect(q.options[0]).toBe("Toshkent");
  });

  it("8. bir qatorda bir nechta variant: 'A) 4   B) 5   C) 6   D) 7'", () => {
    const q = one("1. 2+2?\nA) 4   B) 5   C) 6   D) 7\nJavob: A");
    expect(q.options).toEqual(["4", "5", "6", "7"]);
    expect(q.correct).toBe(0);
  });

  it("9. bir qatordagi variantlar bitta probel bilan: 'a) 1 b) 2 c) 3'", () => {
    expect(one("1. S?\na) 1 b) 2 c) 3\nJavob: c").options).toEqual(["1", "2", "3"]);
  });

  it("10. ko'p qatorli savol matni va ko'p qatorli variant", () => {
    const q = one(
      "1. Quyidagi kod nima chiqaradi?\nconsole.log(1 + '1')\nA) 2\nB) \"11\"\nqator davomi\nJavob: B",
    );
    expect(q.text).toBe("Quyidagi kod nima chiqaradi?\nconsole.log(1 + '1')");
    expect(q.options[1]).toBe('"11" qator davomi');
  });

  it("11. '1-savol.' va 'Savol 2:' ko'rinishlari", () => {
    const qs = parseQuestionsText(
      "1-savol. Birinchi?\nA) a\nB) b\nJavob: A\n\nSavol 2: Ikkinchi?\nA) a\nB) b\nJavob: B",
    );
    expect(qs.map((q) => [q.number, q.text, q.correct])).toEqual([
      [1, "Birinchi?", 0],
      [2, "Ikkinchi?", 1],
    ]);
  });

  it("12. '3.14' kabi son savol raqami deb olinmaydi", () => {
    const q = one("1. Pi soni taxminan?\n3.14 ga yaqinmi?\nA) Ha\nB) Yo'q\nJavob: A");
    expect(q.text).toContain("3.14 ga yaqinmi?");
  });

  it("13. raqamsiz savollar bo'sh qator bilan ajratilgan", () => {
    const qs = parseQuestionsText(
      "Birinchi savol?\nA) a\nB) b\nJavob: A\n\nIkkinchi savol?\nA) c\nB) d\nJavob: B",
    );
    expect(qs.map((q) => q.text)).toEqual(["Birinchi savol?", "Ikkinchi savol?"]);
    expect(qs.map((q) => q.correct)).toEqual([0, 1]);
  });

  it("14. sarlavha qatori (variant/javobsiz birinchi blok) tashlanadi", () => {
    const qs = parseQuestionsText("Matematika fanidan test\n\n1. S?\nA) a\nB) b\nJavob: A");
    expect(qs).toHaveLength(1);
    expect(qs[0]!.text).toBe("S?");
  });

  it("15. Windows qator oxiri (CRLF), tab va NBSP", () => {
    const q = one("1.\u00A0Savol?\r\nA)\tbir\r\nB)\tikki\r\nJavob:\u00A0B\r\n");
    expect(q.text).toBe("Savol?");
    expect(q.options).toEqual(["bir", "ikki"]);
    expect(q.correct).toBe(1);
  });

  it("16. 5 ta variant (A–E)", () => {
    const q = one("1. S?\nA) 1\nB) 2\nC) 3\nD) 4\nE) 5\nJavob: E");
    expect(q.options).toHaveLength(5);
    expect(q.correct).toBe(4);
  });

  it("17. savol ichidagi meta: Mavzu, Qiyinlik, Ball, Fan", () => {
    const q = one(
      "1. S?\nA) a\nB) b\nJavob: A\nMavzu: Kasrlar\nQiyinlik: qiyin\nBall: 2,5\nFan: Matematika",
    );
    expect([q.topic, q.difficulty, q.points, q.subject]).toEqual([
      "Kasrlar",
      "hard",
      2.5,
      "Matematika",
    ]);
  });
});

describe("matn parser: To'g'ri/Noto'g'ri", () => {
  it("18. variantlar 'To'g'ri / Noto'g'ri' → true_false", () => {
    const q = one("1. Yer Quyosh atrofida aylanadi.\nA) To‘g‘ri\nB) Noto‘g‘ri\nJavob: A");
    expect(q.type).toBe("true_false");
    expect(q.correct).toBe(0);
  });

  it("19. variantsiz savol + 'Javob: noto'g'ri' → standart T/F variantlar", () => {
    const q = one("1. Suv 50°C da qaynaydi.\nJavob: Noto'g'ri");
    expect(q.type).toBe("true_false");
    expect(q.options).toEqual(["To'g'ri", "Noto'g'ri"]);
    expect(q.correct).toBe(1);
  });

  it("20. True/False inglizcha va 'Answer: True'", () => {
    const q = one("1. The Earth is round.\nA) False\nB) True\nAnswer: True");
    expect(q.type).toBe("true_false");
    expect(q.correct).toBe(1);
  });
});

describe("matn parser: xatolar va ogohlantirishlar", () => {
  it("21. to'g'ri javob yo'q → NO_ANSWER", () => {
    expect(codes("1. S?\nA) a\nB) b")).toEqual([["NO_ANSWER"]]);
  });

  it("22. bitta variant → TOO_FEW_OPTIONS; variant umuman yo'q → TOO_FEW_OPTIONS", () => {
    expect(codes("1. S?\nA) a\nJavob: A")[0]).toContain("TOO_FEW_OPTIONS");
    expect(codes("1. S?\nJavob: A")[0]).toContain("TOO_FEW_OPTIONS");
  });

  it("23. javob harfi variantlardan tashqarida (E, 3 ta variant) → ANSWER_OUT_OF_RANGE", () => {
    expect(codes("1. S?\nA) a\nB) b\nC) c\nJavob: E")[0]).toEqual(["ANSWER_OUT_OF_RANGE"]);
  });

  it("24. ikkita yulduzcha yoki 'Javob: A, C' → MULTIPLE_ANSWERS", () => {
    expect(codes("1. S?\n*A) a\n*B) b\nC) c")[0]).toEqual(["MULTIPLE_ANSWERS"]);
    expect(codes("1. S?\nA) a\nB) b\nC) c\nJavob: A, C")[0]).toEqual(["MULTIPLE_ANSWERS"]);
  });

  it("25. belgi (*) va 'Javob' qatori mos emas → ANSWER_CONFLICT", () => {
    expect(codes("1. S?\n*A) a\nB) b\nJavob: B")[0]).toEqual(["ANSWER_CONFLICT"]);
  });

  it("26. takroriy savol (katta-kichik harf, apostrof, bo'sh joy farqi bilan ham) → DUPLICATE_IN_FILE", () => {
    const r = codes(
      "1. O‘zbekiston poytaxti?\nA) a\nB) b\nJavob: A\n\n2.   o'zbekiston   POYTAXTI?\nA) a\nB) b\nJavob: A",
    );
    expect(r).toEqual([[], ["DUPLICATE_IN_FILE"]]);
  });

  it("27. bankda bor savol → DUPLICATE_IN_BANK", async () => {
    const { questionTextHash } = await import("./hash");
    expect(
      codes("1. Eski savol?\nA) a\nB) b\nJavob: A", [questionTextHash("eski  SAVOL?")]),
    ).toEqual([["DUPLICATE_IN_BANK"]]);
  });

  it("28. raqam tushib qolgan (1, 2, 4) → NUMBER_GAP ogohlantirishi", () => {
    const r = validateDrafts(
      parseQuestionsText(
        "1. a?\nA) x\nB) y\nJavob: A\n2. b?\nA) x\nB) y\nJavob: A\n4. c?\nA) x\nB) y\nJavob: A",
      ),
      { defaults, existingHashes: new Set() },
    );
    expect(r.map((x) => x.severity)).toEqual(["ok", "ok", "warning"]);
    expect(r[2]!.issues[0]!.message).toContain("2-savoldan keyin 4-savol");
  });

  it("29. variant harflari tushib qolgan (A, C) → LETTER_GAP; bir xil variantlar → DUPLICATE_OPTION", () => {
    expect(codes("1. S?\nA) a\nC) c\nJavob: A")[0]).toEqual(["LETTER_GAP"]);
    expect(codes("1. S?\nA) Ha\nB) ha\nC) Yo'q\nJavob: C")[0]).toEqual(["DUPLICATE_OPTION"]);
  });

  it("30. noto'g'ri qiyinlik va ball → ogohlantirish, standart qiymat olinadi", () => {
    const [v] = validateDrafts(
      parseQuestionsText("1. S?\nA) a\nB) b\nJavob: A\nQiyinlik: juda\nBall: -3"),
      {
        defaults,
        existingHashes: new Set(),
      },
    );
    expect(v!.severity).toBe("warning");
    expect(v!.issues.map((i) => i.code)).toEqual(["BAD_DIFFICULTY", "BAD_POINTS"]);
    expect([v!.payload.difficulty, v!.payload.points]).toEqual(["medium", 1]);
  });

  it("31. standart qiymatlar (import oynasidan) faylda yo'q maydonlarga qo'yiladi", () => {
    const [v] = validateDrafts(parseQuestionsText("1. S?\nA) a\nB) b\nJavob: A\nMavzu: Faylda"), {
      defaults: { subject: "Fizika", topic: "Standart", difficulty: "easy", points: 3 },
      existingHashes: new Set(),
    });
    expect(v!.payload).toMatchObject({
      subject: "Fizika",
      topic: "Faylda",
      difficulty: "easy",
      points: 3,
    });
  });

  it("32. ko'p savollik matn: xatoli savol boshqalarini buzmaydi", () => {
    const qs = parseQuestionsText(
      "1. Birinchi?\nA) a\nB) b\nJavob: A\n2. Variantsiz savol\n3. Uchinchi?\nA) a\nB) b\nC) c\nJavob: C",
    );
    expect(qs.map((q) => [q.number, q.options.length, q.correct])).toEqual([
      [1, 2, 0],
      [2, 0, null],
      [3, 3, 2],
    ]);
  });
});

describe("resolveAnswer", () => {
  it("33. harf, qavsli harf, raqam, matn, kirill harf", () => {
    const opts = ["Olma", "Nok", "Uzum"];
    expect(resolveAnswer("b", opts)).toBe(1);
    expect(resolveAnswer("(C)", opts)).toBe(2);
    expect(resolveAnswer("C) Uzum", opts)).toBe(2);
    expect(resolveAnswer("1", opts)).toBe(0);
    expect(resolveAnswer("nok.", opts)).toBe(1);
    expect(resolveAnswer("В", opts)).toBe(2);
    expect(resolveAnswer("Shaftoli", opts)).toBe(null);
  });
});

describe("preview'da tahrirlash: takrorlarni qayta hisoblash", () => {
  it("34. takroriy savol tahrirlangach yoki chiqarib tashlangach xato yo'qoladi", async () => {
    const { refreshDuplicates } = await import("./validate");
    const issue = {
      level: "error" as const,
      code: "DUPLICATE_IN_FILE" as const,
      message: "Takroriy savol: 1-savol bilan bir xil",
    };
    const items = [
      { id: "a", rowNo: 1, source: "1-savol", hash: "h1", issues: [], active: true },
      { id: "b", rowNo: 2, source: "2-savol", hash: "h2", issues: [issue], active: true }, // matni tahrirlangan (h1→h2)
      { id: "c", rowNo: 3, source: "3-savol", hash: "h1", issues: [], active: true }, // endi takror
    ];
    const changed = refreshDuplicates(items, new Set(["h2"]));
    expect(changed.get("b")).toEqual({
      issues: [
        {
          level: "error",
          code: "DUPLICATE_IN_BANK",
          message: "Takroriy savol: bankda allaqachon bor",
        },
      ],
      severity: "error",
    });
    expect(changed.get("c")!.issues[0]!.code).toBe("DUPLICATE_IN_FILE");
    expect(changed.has("a")).toBe(false);

    // 1-qator chiqarib tashlansa, 3-qator endi birinchi — xato yo'q
    const after = refreshDuplicates(
      [
        { ...items[0]!, active: false },
        items[1]!,
        { ...items[2]!, issues: changed.get("c")!.issues },
      ],
      new Set(),
    );
    expect(after.get("c")).toEqual({ issues: [], severity: "ok" });
  });
});

describe("sahifa chegarasi va bo'sh qatorlar", () => {
  it("35. variantlar orasidagi bo'sh qator (PDF sahifa chegarasi) savolni bo'lmaydi", () => {
    const qs = parseQuestionsText(
      "1. Savol?\nA) bir\nB) ikki\n\n\nC) uch\nD) to'rt\nJavob: C\n\n2. Keyingi?\nA) x\nB) y\nJavob: A",
    );
    expect(qs.map((q) => [q.number, q.options.length, q.correct])).toEqual([
      [1, 4, 2],
      [2, 2, 0],
    ]);
  });

  it("36. raqamsiz savollar: bo'sh qatordan keyingi 'A)' — yangi savol emas, lekin yangi matn — yangi savol", () => {
    const qs = parseQuestionsText(
      "Birinchi?\nA) a\nB) b\nJavob: B\n\nIkkinchi?\nA) c\nB) d\nJavob: A",
    );
    expect(qs).toHaveLength(2);
    expect(qs[1]!.options).toEqual(["c", "d"]);
  });
});

describe("OCR matni", () => {
  it("37. tesseract shovqini: 'Cc) 90', 'A)4' (bo'sh joysiz), bo'sh qatorlar bilan ajratilgan variantlar", async () => {
    const { parseOcrText } = await import("./parse-file");
    const ocr =
      "1. Uchburchak burchaklari yig'indisi?\nA) 180\n\nB) 270\n\nCc) 90\n\nD) 360\n\nJavob: A\n\n2. Kvadrat tomonlari?\nA)4\n\nBb)6\n\nJavob: A";
    const qs = parseOcrText(ocr);
    expect(qs.map((q) => [q.number, q.options, q.correct])).toEqual([
      [1, ["180", "270", "90", "360"], 0],
      [2, ["4", "6"], 0],
    ]);
  });
});
