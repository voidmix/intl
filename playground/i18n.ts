import { createI18n, createReactI18n } from "../src/index";

export const i18n = createI18n({
  locales: ["en", "zh", "ja", "ru", "ar"] as const,
  defaultLocale: "en",
  namespaces: {
    common: {
      en: () => import("./messages/en/common").then((m) => m.common),
      zh: () => import("./messages/zh/common").then((m) => m.common),
      ja: () => import("./messages/ja/common").then((m) => m.common),
      ru: () => import("./messages/ru/common").then((m) => m.common),
      ar: () => import("./messages/ar/common").then((m) => m.common),
    },
    settings: {
      en: () => import("./messages/en/settings").then((m) => m.settings),
      zh: () => import("./messages/zh/settings").then((m) => m.settings),
      ja: () => import("./messages/ja/settings").then((m) => m.settings),
      ru: () => import("./messages/ru/settings").then((m) => m.settings),
      ar: () => import("./messages/ar/settings").then((m) => m.settings),
    },
  },
});

export type AppLocale = (typeof i18n.locales)[number];

export const { I18nProvider, NamespaceProvider, useLocale, useTranslations, useI18n } =
  createReactI18n(i18n);
