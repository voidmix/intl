import type { LocaleMessages } from "../../../src/core";
import type { settings as enSettings } from "../en/settings";

export const settings = {
  title: "Настройки рабочего пространства",
  billing: {
    plan: "Текущий тариф: {plan} ({price, number, ::currency/USD}/мес.)",
    seats:
      "{count, plural, =0 {Нет активных мест} one {# активное место} few {# активных места} many {# активных мест} other {# активных мест}}",
    renewsOn: "Продление {date, date, medium}",
  },
  dangerZone: "Удалить рабочее пространство <name>{workspace}</name> навсегда.",
} as const satisfies LocaleMessages<typeof enSettings>;
