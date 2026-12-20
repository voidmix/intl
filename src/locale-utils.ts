import type { Direction } from "./types";

const RTL_LANGS = new Set([
  "ar",
  "arc",
  "ckb",
  "dv",
  "fa",
  "he",
  "iw",
  "khw",
  "ks",
  "ps",
  "sd",
  "ug",
  "ur",
  "yi",
]);

export function createRtlSet(locales?: readonly string[]) {
  return locales && new Set(locales.map((locale) => locale.toLowerCase()));
}

export function getDirection(locale: string, rtlLocales?: ReadonlySet<string>): Direction {
  const normalized = locale.toLowerCase();
  if (rtlLocales?.has(normalized)) return "rtl";
  const [base = "", script] = normalized.split(/[-_]/);
  if (script && /^[a-z]{4}$/.test(script)) {
    return /^(arab|hebr|thaa|nkoo|adlm|rohg|syrc|samr|mand|yezi|mend|sogd|sogo|armi|phnx|khar|lydi|prti|phli|phlp|avst|chrs|elym|hung|merc|mero|narb|sarb|nbat|palm|hatr|orkh|ougr)$/.test(
      script,
    )
      ? "rtl"
      : "ltr";
  }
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

  const exact = locales.find((locale) => locale.toLowerCase() === cleaned);
  if (exact) return exact;

  const parts = cleaned.split("-");
  const base = parts[0]!;
  const candidates = locales.filter((l) => l.toLowerCase().split("-")[0] === base);
  if (!candidates.length) return undefined;

  // Custom identifiers are allowed on an exact match. Do not turn a damaged
  // saved value such as "en-US%" into a preference just because it starts with en.
  let requested: Intl.Locale | undefined;
  if (typeof Intl !== "undefined" && typeof Intl.Locale === "function") {
    try {
      requested = new Intl.Locale(cleaned);
    } catch {
      return undefined;
    }
  } else if (!/^[a-z]{1,8}(?:-[a-z0-9]{1,8})*$/.test(cleaned)) {
    return undefined;
  }

  if (candidates.length === 1) return candidates[0];

  // Preserve explicit subtags, then use likely scripts for regional variants.
  // Non-standard app locales and runtimes without Intl.Locale still work.
  while (parts.length > 2) {
    parts.pop();
    const prefix = parts.join("-");
    const parent = candidates.find((l) => l.toLowerCase() === prefix);
    if (parent) return parent;
  }
  const generic = candidates.find((l) => l.toLowerCase() === base);
  if (!requested) return generic ?? candidates[0];
  try {
    const script = requested.maximize().script;
    let sameScript: Locale | undefined;
    for (const candidate of candidates) {
      if (candidate === generic) continue;
      const tag = new Intl.Locale(candidate);
      if (tag.maximize().script !== script) continue;
      if (requested.region && tag.region === requested.region) return candidate;
      if (requested.script && tag.script === requested.script) return candidate;
      sameScript ??= candidate;
    }
    if (
      sameScript &&
      (requested.script || !generic || new Intl.Locale(base).maximize().script !== script)
    ) {
      return sameScript;
    }
  } catch {
    // Fall back to the configured base or the first regional variant.
  }
  return generic ?? candidates[0];
}
