import type { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { httpStatusFor, isSameOriginJson } from "./action-route";

const req = (h: Record<string, string>) => ({ headers: new Headers(h) }) as unknown as NextRequest;

describe("API: CSRF va holat kodlari", () => {
  it("o'z saytimizdan JSON so'rov qabul qilinadi", () => {
    expect(
      isSameOriginJson(
        req({
          "content-type": "application/json",
          origin: "http://localhost:3000",
          host: "localhost:3000",
          "sec-fetch-site": "same-origin",
        }),
      ),
    ).toBe(true);
  });

  it("boshqa saytdan kelgan so'rov rad etiladi", () => {
    expect(
      isSameOriginJson(
        req({
          "content-type": "application/json",
          origin: "https://evil.test",
          host: "localhost:3000",
        }),
      ),
    ).toBe(false);
    expect(
      isSameOriginJson(req({ "content-type": "application/json", "sec-fetch-site": "cross-site" })),
    ).toBe(false);
  });

  it("JSON bo'lmagan (oddiy forma) so'rov rad etiladi", () => {
    expect(isSameOriginJson(req({ "content-type": "text/plain", host: "localhost:3000" }))).toBe(
      false,
    );
    expect(isSameOriginJson(req({ host: "localhost:3000" }))).toBe(false);
  });

  it("xato kodlari HTTP holatiga mos", () => {
    expect(httpStatusFor({ ok: true, data: 1 })).toBe(200);
    expect(httpStatusFor({ ok: false, error: { code: "NOT_FOUND", message: "" } })).toBe(404);
    expect(httpStatusFor({ ok: false, error: { code: "VALIDATION", message: "" } })).toBe(400);
    expect(httpStatusFor({ ok: false, error: { code: "INTERNAL", message: "" } })).toBe(500);
  });
});
