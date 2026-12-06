import type { LocaleMessages } from "@voidmix/intl/core";
import type { common as enCommon } from "../en/common";

export const common = {
  brand: "@voidmix/intl × TanStack Start",
  nav: {
    home: "الرئيسية",
    settings: "الإعدادات (مساحة أسماء كسولة)",
    about: "حول (رابط مترجم)",
  },
  language: "اللغة",
  hero: {
    title: "تدويل SSR بدون خطوة ترجمة",
    subtitle: "تم تحديد اللغة على الخادم ({source}) مع تقسيم الحزم وعزل ذاكرة CDN.",
  },
  files:
    "{count, plural, =0 {لا توجد تغييرات معلقة في <code>{repo}</code>} one {<strong>تغيير واحد</strong> معلق في <code>{repo}</code>} two {<strong>تغييران</strong> معلقان في <code>{repo}</code>} few {<strong>#</strong> تغييرات معلقة في <code>{repo}</code>} many {<strong>#</strong> تغييراً معلقاً في <code>{repo}</code>} other {<strong>#</strong> تغيير معلق في <code>{repo}</code>}}",
  about: {
    heading: "صفحة عامة قابلة للتخزين في CDN",
    body: "تعتمد هذه الصفحة على مسار الرابط فقط (/{locale}/about) دون قراءة ملفات تعريف الارتباط، للحفاظ على التخزين المؤقت في CDN.",
    switchPublicUrl: "تبديل الرابط المترجم:",
  },
} as const satisfies LocaleMessages<typeof enCommon>;
