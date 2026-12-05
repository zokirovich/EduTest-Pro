/**
 * Barcha UI matnlari (o'zbek, lotin). Komponentlarda matnni to'g'ridan-to'g'ri yozmang —
 * shu yerga qo'shing va `t("bo'lim.kalit")` yoki `messages.bo'lim.kalit` orqali oling.
 */
export const uz = {
  app: {
    name: "EduTest Pro",
    tagline: "Maktab va o'quv markazlari uchun online test imtihon platformasi",
  },
  common: {
    loading: "Yuklanmoqda…",
    save: "Saqlash",
    cancel: "Bekor qilish",
    back: "Orqaga",
    home: "Bosh sahifa",
    retry: "Qayta urinish",
  },
  home: {
    statusTitle: "Tizim holati",
    statusEnv: "Muhit sozlamalari",
    statusSupabase: "Supabase ulanishi",
    statusOk: "Ishlayapti",
    statusFail: "Ulanib bo'lmadi",
    checkedAt: "Tekshirilgan vaqt",
    stageNote: "0-bosqich: loyiha asosi tayyor. Kirish sahifasi 1-bosqichda qo'shiladi.",
    features: {
      teacherTitle: "O'qituvchi",
      teacherText: "Savollar bankini yuklaydi, imtihon yaratadi va natijalarni kuzatadi.",
      studentTitle: "O'quvchi",
      studentText: "Har biriga alohida tasodifiy variant, vaqt nazorati serverda.",
      resultsTitle: "Natijalar",
      resultsText: "Ball faqat serverda hisoblanadi va kabinetga tushadi.",
    },
  },
  errors: {
    UNAUTHENTICATED: "Avval tizimga kiring.",
    FORBIDDEN: "Bu amal uchun ruxsatingiz yo'q.",
    VALIDATION: "Kiritilgan ma'lumotlar noto'g'ri. Maydonlarni tekshiring.",
    RATE_LIMITED: "Juda ko'p urinish. Birozdan so'ng qayta urinib ko'ring.",
    NOT_FOUND: "Ma'lumot topilmadi.",
    CONFLICT: "Ma'lumot allaqachon o'zgargan. Sahifani yangilang.",
    BUSINESS_RULE: "Amalni bajarib bo'lmaydi.",
    INTERNAL: "Kutilmagan xato yuz berdi. Keyinroq qayta urinib ko'ring.",
    notFoundTitle: "Sahifa topilmadi",
    notFoundText: "Siz qidirgan sahifa mavjud emas yoki ko'chirilgan.",
  },
} as const;

export type Messages = typeof uz;
