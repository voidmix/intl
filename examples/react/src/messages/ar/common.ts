import type { LocaleMessages } from "@voidmix/intl/core";
import type { common as enCommon } from "../en/common";

export const common = {
  title: "@voidmix/intl + React",
  subtitle: "تنسيق ICU بدون خطوة ترجمة مع تحميل كسول لكل لغة ومساحة أسماء.",
  language: "اللغة",
  greeting: "مرحباً بعودتك يا {name}!",
  role: "{role, select, admin {مسؤول مساحة العمل} member {عضو الفريق} other {ضيف}}",
  rank: "المركز {place, number} في لوحة الصدارة",
  files:
    "{count, plural, =0 {لا توجد ملفات معدلة في <code>{repo}</code>} one {تم تعديل <strong>ملف واحد</strong> في <code>{repo}</code>} two {تم تعديل <strong>ملفين</strong> في <code>{repo}</code>} few {تم تعديل <strong>#</strong> ملفات في <code>{repo}</code>} many {تم تعديل <strong>#</strong> ملفاً في <code>{repo}</code>} other {تم تعديل <strong>#</strong> ملف في <code>{repo}</code>}}",
  tos: "بالمتابعة، فإنك توافق على <terms>الشروط</terms> و<privacy>سياسة الخصوصية</privacy>.",
  openSettings: "تحميل مساحة أسماء الإعدادات",
  hideSettings: "إخفاء الإعدادات",
  loading: "جارٍ التحميل…",
} as const satisfies LocaleMessages<typeof enCommon>;
