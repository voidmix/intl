import type { LocaleMessages } from "@voidmix/intl/core";
import type { settings as enSettings } from "../en/settings";

export const settings = {
  heading: "الفوترة والمقاعد (مساحة أسماء كسولة)",
  plan: "الخطة الحالية: {plan} ({price, number, ::currency/USD}/شهرياً)",
  renewsOn: "التجديد القادم: {date, date, medium}",
  seats:
    "{count, plural, =0 {لا توجد مقاعد نشطة} one {مقعد نشط واحد} two {مقعدان نشطان} few {# مقاعد نشطة} many {# مقعداً نشطاً} other {# مقعد نشط}}",
} as const satisfies LocaleMessages<typeof enSettings>;
