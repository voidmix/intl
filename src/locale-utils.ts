import type { Direction } from "./types";

const RTL_LANGS = new Set([
  "ar",
  "arc",
  "ckb",
  "dv",
  "fa",
  "ha",
  "he",
  "iw",
  "khw",
  "ks",
  "ku",
  "ps",
  "sd",
  "ug",
  "ur",
  "yi",
]);

export function getDirection(locale: string, rtlLocales?: ReadonlySet<string>): Direction {
  const normalized = locale.toLowerCase();
  if (rtlLocales?.has(normalized)) return "rtl";
  const base = normalized.split(/[-_]/)[0] ?? normalized;
  if (rtlLocales?.has(base)) return "rtl";
  return RTL_LANGS.has(base) ? "rtl" : "ltr";
}

export function matchLocale<Locale extends string>(
  tag: string | null | undefined,
  locales: readonly Locale[],
): Locale | undefined {
  if (!tag) return undefined;
  const cleaned = tag.trim().toLowerCase().replace(/_/g, "-");
  if (!cleaned) return undefined;

  // 1. Exact case-insensitive match (e.g. "zh-Hans" -> "zh-Hans", "en" -> "en")
  for (const locale of locales) {
    if (locale.toLowerCase() === cleaned) return locale;
  }

  // 2. Prefix / subtag fallback (e.g. "zh-Hans-CN" -> "zh-Hans" -> "zh")
  const parts = cleaned.split("-");
  while (parts.length > 1) {
    parts.pop();
    const prefix = parts.join("-");
    for (const locale of locales) {
      if (locale.toLowerCase() === prefix) return locale;
    }
  }

  // 3. Base language match against regional configured locales (e.g. "en" -> "en-US")
  const base = cleaned.split("-")[0];
  if (base) {
    for (const locale of locales) {
      if (locale.toLowerCase().split("-")[0] === base) return locale;
    }
  }

  return undefined;
}
