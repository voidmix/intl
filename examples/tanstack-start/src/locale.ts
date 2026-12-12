import {
  extractLeadingPathLocale,
  resolveRequestLocale,
} from "@voidmix/intl/server";
import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { i18n, LOCALE_STORAGE_KEY } from "./i18n";

export const loadRootLocale = createServerFn().handler(async () => {
  const resolved = resolveRequestLocale(getRequest(), {
    locales: i18n.locales,
    defaultLocale: i18n.defaultLocale,
    storageKey: LOCALE_STORAGE_KEY,
    extractPathLocale: extractLeadingPathLocale,
  });

  // Public localized URLs (`/$lang/about`) return `vary: null` so CDNs can cache them safely.
  // Dynamic routes (`/`, `/settings`) return `"Cookie, Accept-Language"`.
  if (resolved.vary) {
    setResponseHeader("Vary", resolved.vary);
  }

  const payload = await i18n.load(resolved.locale, ["common"]);
  return {
    ...payload,
    source: resolved.source,
  };
});

export const loadSettingsLocale = createServerFn().handler(async () => {
  const resolved = resolveRequestLocale(getRequest(), {
    locales: i18n.locales,
    defaultLocale: i18n.defaultLocale,
    storageKey: LOCALE_STORAGE_KEY,
  });
  const payload = await i18n.load(resolved.locale, ["settings"]);
  return {
    locale: payload.locale,
    settings: payload.messages.settings,
    fallbackMessages: payload.fallbackMessages,
  };
});
