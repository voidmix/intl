import type { LocaleMessages } from "../../../src/core";
import type { settings as enSettings } from "../en/settings";

export const settings = {
  title: "إعدادات مساحة العمل",
  billing: {
    plan: "الخطة الحالية: {plan} ({price, number, ::currency/USD}/شهرياً)",
    seats:
      "{count, plural, =0 {لا توجد مقاعد نشطة} one {مقعد نشط واحد} two {مقعدان نشطان} few {# مقاعد نشطة} many {# مقعداً نشطاً} other {# مقعد نشط}}",
    renewsOn: "يتجدد في {date, date, medium}",
  },
  dangerZone: "حذف مساحة العمل <name>{workspace}</name> نهائياً.",
} as const satisfies LocaleMessages<typeof enSettings>;
