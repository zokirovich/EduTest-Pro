# Import namunalari

Test banki → **Fayldan import** oynasida sinab ko'rish uchun fayllar.

| Fayl                | Nima ko'rsatadi                                                                                                                                                                                                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `savollar-100.txt`  | 100 ta savol, **har xil yozilish uslublari** aralash: `1.` / `41)`, `A)` / `A.`, kichik harfli javob, bir qatordagi variantlar, `Toʻgʻri javob` (ʻ apostrof), `*` bilan belgilangan to'g'ri variant, To'g'ri/Noto'g'ri (variantli va variantsiz), `Mavzu:` / `Qiyinlik:` / `Ball:` qatorlari. Hammasi xatosiz o'qiladi. |
| `savollar-100.docx` | Xuddi shu 100 ta savol Word'da. Savollar **Word avtomatik raqamlashi** bilan (raqamlar matnda yo'q — numbering.xml'dan tiklanadi).                                                                                                                                                                                      |
| `savollar-100.xlsx` | Xuddi shu 100 ta savol jadvalda: `Savol, A, B, C, D, Javob, Tur, Mavzu, Qiyinlik, Ball`. Ustunlar avtomatik topiladi.                                                                                                                                                                                                   |
| `savollar-100.csv`  | Xuddi shu jadval CSV ko'rinishida (UTF-8 BOM bilan — Excel o'zbek harflarini to'g'ri ochadi).                                                                                                                                                                                                                           |
| `xatoli-namuna.txt` | 11 ta savol: 2 tasi to'g'ri, 2 tasida ogohlantirish, 7 tasida **xato** (javob yo'q, bitta variant, javob harfi chegaradan tashqari, takroriy savol, ikkita to'g'ri javob, belgi va javob qatori mos emas, "A, C"). Xatolar alohida panelda ko'rsatiladi.                                                                |
| `matnli-namuna.pdf` | 10 ta savol, matn qatlami bor PDF (7-savol sahifa chegarasida bo'lingan — baribir to'g'ri o'qiladi).                                                                                                                                                                                                                    |
| `skaner-namuna.pdf` | Faqat rasm (skaner) — matn qatlami yo'q: import **"OCR kerak"** holatiga o'tadi. OCR uchun serverda `OCR_SPACE_API_KEY` kerak (`.env.example`ga qarang).                                                                                                                                                                |

**Takrorni aniqlash:** to'rtta `savollar-100.*` faylidagi savollar bir xil. Bittasini bankka import
qilgach, boshqasini o'sha bankka yuklasangiz — barcha 100 ta savol "Takroriy savol: bankda allaqachon bor"
deb ko'rsatiladi (matn katta-kichik harf, apostrof turi va bo'sh joylardan qat'i nazar solishtiriladi).

Matn formatining qisqa qoidasi:

```text
1. Savol matni?
A) birinchi variant
B) ikkinchi variant
C) uchinchi variant
To'g'ri javob: B
Mavzu: Kasrlar        (ixtiyoriy)
Qiyinlik: o'rta       (ixtiyoriy: oson / o'rta / qiyin)
Ball: 2               (ixtiyoriy)
```
