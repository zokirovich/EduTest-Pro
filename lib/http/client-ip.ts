/**
 * Mijoz IP manzilini aniqlash.
 *
 * Muammo: `X-Forwarded-For` ni mijozning o'zi ham yubora oladi. Uning birinchi qiymatiga
 * ishonilsa, hujumchi har so'rovda boshqa "IP" yozib, IP bo'yicha cheklovni chetlab o'tadi.
 *
 * Qoida (ishonchlilik tartibida):
 *  1. `TRUSTED_IP_HEADER` berilgan bo'lsa — faqat shu header (o'z proxy'ingiz uni qo'yadi).
 *  2. Vercel'da — `x-real-ip`: Vercel uni o'zi qo'yadi va mijoz qiymatini almashtiradi.
 *  3. Boshqa holat (lokal ishlab chiqish) — `x-forwarded-for` ning birinchi qiymati.
 *     Bu ishonchsiz; production'da shunday ishlasa ogohlantirish yoziladi.
 *
 * Har qanday holatda qiymat haqiqiy IPv4/IPv6 bo'lishi shart, aks holda null qaytadi:
 * ixtiyoriy matn bilan cheksiz ko'p cheklov kalitlari yaratib bo'lmaydi.
 */

export type HeaderReader = { get(name: string): string | null };

export type IpSource = "trusted-header" | "vercel" | "forwarded-unverified";

export type IpConfig = {
  /** Masalan "x-real-ip" yoki "cf-connecting-ip". Kichik harf, faqat harf/raqam/chiziqcha. */
  trustedHeader?: string;
  /** process.env.VERCEL === "1" */
  onVercel: boolean;
};

const MAX_IP_LENGTH = 45;

const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/** IPv4 yoki IPv6 ekanini tekshiradi (Node va Edge muhitida bir xil ishlaydi). */
export function isValidIp(value: string): boolean {
  if (IPV4_RE.test(value)) return true;
  if (!value.includes(":") || !/^[0-9a-fA-F:.]+$/.test(value)) return false;
  try {
    // URL tahlilchisi IPv6 manzilni standart bo'yicha tekshiradi
    return new URL(`http://[${value}]/`).hostname.length > 2;
  } catch {
    return false;
  }
}

/** Bitta qiymatni tekshiradi: bo'sh joy, IPv6 qavslari va port olib tashlanadi. */
export function normalizeIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (value.length === 0 || value.length > MAX_IP_LENGTH + 8) return null;

  // [2001:db8::1]:443 → 2001:db8::1
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (bracketed?.[1]) value = bracketed[1];
  // 203.0.113.5:8080 → 203.0.113.5 (faqat IPv4 da port ":" bilan ajraladi)
  const v4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(value);
  if (v4WithPort?.[1]) value = v4WithPort[1];

  if (value.length > MAX_IP_LENGTH || !isValidIp(value)) return null;
  return value.toLowerCase();
}

/** Vergul bilan ajratilgan ro'yxatning birinchi qiymati. */
function firstOf(raw: string | null): string | null {
  if (!raw) return null;
  return normalizeIp(raw.split(",")[0]);
}

export function ipSource(config: IpConfig): IpSource {
  if (config.trustedHeader) return "trusted-header";
  if (config.onVercel) return "vercel";
  return "forwarded-unverified";
}

export function resolveClientIp(headers: HeaderReader, config: IpConfig): string | null {
  switch (ipSource(config)) {
    case "trusted-header":
      return firstOf(headers.get(config.trustedHeader!));
    case "vercel":
      return normalizeIp(headers.get("x-real-ip")) ?? firstOf(headers.get("x-forwarded-for"));
    case "forwarded-unverified":
      return firstOf(headers.get("x-forwarded-for")) ?? normalizeIp(headers.get("x-real-ip"));
  }
}
