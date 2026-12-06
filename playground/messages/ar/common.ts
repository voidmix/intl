import type { LocaleMessages } from "../../../src/core";
import type { common as enCommon } from "../en/common";

export const common = {
  brand: "كيبيفو",
  hero: {
    title: "أطلق أسرع مع {count} لغات بدون خطوة ترجمة",
    subtitle: "مدعوم بـ ICU MessageFormat والتحميل الكسول واستنتاج TypeScript الكامل.",
  },
  greeting: "مرحباً بعودتك يا {name}!",
  files:
    "{count, plural, =0 {لا توجد ملفات معدلة في {repo}} one {تم تعديل ملف واحد في {repo}} two {تم تعديل ملفين في {repo}} few {تم تعديل # ملفات في {repo}} many {تم تعديل # ملفاً في {repo}} other {تم تعديل # ملف في {repo}}}",
  roleBadge: "{role, select, admin {مسؤول مساحة العمل} member {عضو الفريق} other {ضيف}}",
  rank: "المركز {place, number} إجمالاً",
  tos: "بالمتابعة، فإنك توافق على <terms>شروط الخدمة</terms> و<privacy>سياسة الخصوصية</privacy>.",
  literalBraces: "استخدم صيغة '{variable}' في قوالب {env}.",
  switchLanguage: "اللغة",
  openSettings: "فتح الإعدادات (مساحة أسماء كسولة)",
  closeSettings: "إخفاء الإعدادات",
} as const satisfies LocaleMessages<typeof enCommon>;
