/* eslint-disable no-console -- CLI skript: natijani terminalga chiqaradi */
// WCAG 2.1 kontrast tekshiruvi: app/globals.css dagi light va dark tokenlar juftliklari.
// Ishga tushirish: node scripts/check-contrast.mjs   (AA dan past juftlik bo'lsa — exit 1)
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function block(selector) {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`${selector} topilmadi`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]),
  );
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

// [matn, fon, minimal nisbat]  4.5 — oddiy matn, 3 — katta matn / UI chegaralari / grafik elementlari
const PAIRS = [
  ["foreground", "background", 4.5],
  ["foreground", "card", 4.5],
  ["muted-foreground", "background", 4.5],
  ["muted-foreground", "card", 4.5],
  ["muted-foreground", "muted", 4.5],
  ["primary-foreground", "primary", 4.5],
  ["primary", "card", 4.5],
  ["primary", "background", 4.5],
  ["secondary-foreground", "secondary", 4.5],
  ["accent-foreground", "accent", 4.5],
  ["success", "card", 4.5],
  ["success", "success-soft", 4.5],
  ["warning", "card", 4.5],
  ["warning", "warning-soft", 4.5],
  ["destructive", "card", 4.5],
  ["destructive", "destructive-soft", 4.5],
  ["destructive-foreground", "destructive-solid", 4.5],
  ["sidebar-foreground", "sidebar", 4.5],
  ["sidebar-muted", "sidebar", 4.5],
  ["sidebar-active-foreground", "sidebar-active", 4.5],
  ["input", "card", 3],
  ["ring", "card", 3],
  ["chart-1", "card", 3],
  ["chart-2", "card", 3],
  ["chart-3", "card", 3],
  ["chart-4", "card", 3],
  ["chart-5", "card", 3],
];

let failed = 0;
for (const [name, selector] of [
  ["Light", ":root"],
  ["Dark", ".dark"],
]) {
  const t = block(selector);
  console.log(`\n${name} rejim`);
  for (const [fg, bg, min] of PAIRS) {
    if (!t[fg] || !t[bg]) {
      console.log(`  ✗ ${fg} / ${bg}: token topilmadi`);
      failed++;
      continue;
    }
    const ratio = contrast(t[fg], t[bg]);
    const ok = ratio >= min;
    if (!ok) failed++;
    console.log(
      `  ${ok ? "✓" : "✗"} ${fg.padEnd(26)} / ${bg.padEnd(18)} ${ratio.toFixed(2).padStart(5)} (min ${min})`,
    );
  }
}
console.log(
  failed
    ? `\n${failed} ta juftlik WCAG AA dan past`
    : "\nHamma juftliklar WCAG AA talabiga javob beradi",
);
process.exit(failed ? 1 : 0);
