import { createRtlSet, getDirection, matchLocale } from "./locale-utils";
import type { Direction } from "./types";

export { getDirection, matchLocale };

export const DEFAULT_LOCALE_STORAGE_KEY = "locale";

export interface CookieOptions {
  /** Cookie name. Defaults to `"locale"`. */
  storageKey?: string;
  /** Cookie Path. Defaults to `"/"`. */
  path?: string;
  /** Cookie Max-Age in seconds. Defaults to `31536000` (1 year). */
  maxAge?: number;
  /** Cookie SameSite attribute. Defaults to `"Lax"`. */
  sameSite?: "Lax" | "Strict" | "None";
  /** Cookie Domain attribute. */
  domain?: string;
  /** Add `Secure` flag. */
  secure?: boolean;
}

export function parseLocaleCookie<Locale extends string>(
  cookieHeader: string | null | undefined,
  options: {
    locales: readonly Locale[];
    storageKey?: string;
  },
): Locale | undefined {
  if (!cookieHeader) return undefined;
  const key = options.storageKey ?? DEFAULT_LOCALE_STORAGE_KEY;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex === -1) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name !== key) continue;
    const raw = part.slice(eqIndex + 1).trim();
    if (!raw) continue;
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      // A damaged preference must not hide a valid cookie or language header.
      continue;
    }
    const matched = matchLocale(decoded, options.locales);
    if (matched) return matched;
  }
  return undefined;
}

export function serializeLocaleCookie(locale: string, options: CookieOptions = {}): string {
  const key = options.storageKey ?? DEFAULT_LOCALE_STORAGE_KEY;
  const path = options.path ?? "/";
  const maxAge = options.maxAge ?? 31_536_000;
  const sameSite = options.sameSite ?? "Lax";
  let cookie = `${key}=${encodeURIComponent(locale)}; Path=${path}; Max-Age=${maxAge}; SameSite=${sameSite}`;
  if (options.domain) cookie += `; Domain=${options.domain}`;
  if (options.secure) cookie += "; Secure";
  return cookie;
}

export function parseAcceptLanguage<Locale extends string>(
  header: string | null | undefined,
  locales: readonly Locale[],
): Locale | undefined {
  if (!header) return undefined;
  const ranges = header.split(",").flatMap((entry) => {
    const match =
      /^(\*|[a-z]{1,8}(?:-[a-z0-9]{1,8})*)(?:\s*;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(
        entry.trim(),
      );
    return match ? [{ tag: match[1]!.toLowerCase(), q: Number(match[2] ?? 1) }] : [];
  });
  // A more specific range takes precedence, including explicit exclusions.
  const preferences = locales.map((locale) => {
    const name = locale.toLowerCase();
    let best: (typeof ranges)[number] | undefined;
    for (const range of ranges) {
      if (range.tag === "*" || (name !== range.tag && !name.startsWith(range.tag + "-"))) continue;
      if (!best || range.tag.length > best.tag.length) best = range;
    }
    return best;
  });
  // A wildcard may select a remaining locale, never one already covered by
  // a range or regional fallback. A bare wildcard gives no preference hint.
  let wildcard: Locale | undefined;
  if (ranges.some(({ tag, q }) => tag === "*" && q > 0)) {
    const mentioned = new Set(ranges.map(({ tag }) => matchLocale(tag, locales)));
    const remaining = locales.filter((locale, i) => !preferences[i] && !mentioned.has(locale));
    if (remaining.length < locales.length) wildcard = remaining[0];
  }
  for (const { tag, q } of ranges.sort((a, b) => b.q - a.q)) {
    if (!q) continue;
    if (tag === "*") {
      if (wildcard) return wildcard;
      continue;
    }
    const matched = matchLocale(
      tag,
      locales.filter((_, index) => {
        const specific = preferences[index];
        if (!specific) return true;
        if (!specific.q) return false;
        return !specific.tag.startsWith(tag + "-") || specific.q >= q;
      }),
    );
    if (matched) return matched;
  }
  return undefined;
}

export type LocaleResolutionSource = "path" | "cookie" | "header" | "default";

export interface ResolveRequestLocaleOptions<Locale extends string> {
  readonly locales: readonly Locale[];
  readonly defaultLocale: Locale;
  readonly storageKey?: string;
  readonly rtlLocales?: readonly string[];
  /**
   * Optional extractor for URL-prefixed localized routes (e.g. `/en/privacy`, `/ja`).
   * When matched, cookie & Accept-Language are intentionally ignored and `vary` is `null`
   * so localized public pages remain CDN-cacheable without `Vary: Cookie`.
   */
  readonly extractPathLocale?: (pathname: string) => string | undefined;
}

export interface ResolvedRequestLocale<Locale extends string> {
  readonly locale: Locale;
  readonly dir: Direction;
  readonly source: LocaleResolutionSource;
  /**
   * Recommended `Vary` header value.
   * `null` when resolved solely from the URL path (safe for public CDN caching).
   * `"Cookie, Accept-Language"` when negotiated from request headers/cookies.
   */
  readonly vary: string | null;
}

export function extractLeadingPathLocale(pathname: string): string | undefined {
  const trimmed = pathname.startsWith("/") ? pathname.slice(1) : pathname;
  const firstSegment = trimmed.split("/", 1)[0];
  return firstSegment || undefined;
}

// Only configured path segments can bypass header negotiation.
function pathLocale<L extends string>(segment: string | undefined, locales: readonly L[]) {
  const normalized = segment?.toLowerCase();
  return locales.find((locale) => locale.toLowerCase() === normalized);
}

export function stripLocaleFromPathname<Locale extends string>(
  pathname: string,
  locales: readonly Locale[],
): { readonly locale: Locale | undefined; readonly pathname: string } {
  const normalized = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const first = extractLeadingPathLocale(normalized);
  if (!first) return { locale: undefined, pathname: "/" };

  const exact = pathLocale(first, locales);
  if (!exact) return { locale: undefined, pathname: normalized };

  return { locale: exact, pathname: normalized.slice(1 + first.length) || "/" };
}

export function localizePathname<Locale extends string>(
  pathname: string,
  locale: Locale,
  options: {
    readonly locales: readonly Locale[];
    readonly defaultLocale?: Locale;
    /** Whether to include the locale prefix for `defaultLocale`. Defaults to `true`. */
    readonly prefixDefaultLocale?: boolean;
  },
): string {
  const { pathname: stripped } = stripLocaleFromPathname(pathname, options.locales);
  const prefixDefault = options.prefixDefaultLocale ?? true;
  if (!prefixDefault && options.defaultLocale && locale === options.defaultLocale) {
    return stripped;
  }
  return stripped === "/" ? `/${locale}` : `/${locale}${stripped}`;
}

export interface AlternateLink {
  readonly rel: "alternate";
  readonly hrefLang: string;
  readonly href: string;
}

/**
 * Generates SEO `<link rel="alternate" hrefLang="..." href="..." />` descriptors
 * for localized public routes (including `x-default`).
 */
export function getAlternateLinks<Locale extends string>(
  pathname: string,
  options: {
    readonly origin: string;
    readonly locales: readonly Locale[];
    readonly defaultLocale: Locale;
    readonly prefixDefaultLocale?: boolean;
    readonly xDefaultLocale?: Locale | false;
  },
): AlternateLink[] {
  const baseOrigin = options.origin.replace(/\/+$/, "");
  const links: AlternateLink[] = options.locales.map((locale) => ({
    rel: "alternate",
    hrefLang: locale,
    href: `${baseOrigin}${localizePathname(pathname, locale, options)}`,
  }));

  if (options.xDefaultLocale !== false) {
    const xDefault = options.xDefaultLocale ?? options.defaultLocale;
    links.push({
      rel: "alternate",
      hrefLang: "x-default",
      href: `${baseOrigin}${localizePathname(pathname, xDefault, options)}`,
    });
  }

  return links;
}

/**
 * Returns a locale ONLY when explicitly indicated by the request (`Cookie` or `Accept-Language`).
 * Returns `undefined` when no hint matches, making it ideal for optional per-request signals
 * (such as email/notification locale where falling back to `defaultLocale` would override a user's DB preference).
 */
export function resolveRequestLocaleHint<Locale extends string>(
  headers: Headers,
  options: {
    readonly locales: readonly Locale[];
    readonly storageKey?: string;
  },
): Locale | undefined {
  return negotiate(headers, options)?.locale;
}

function negotiate<L extends string>(
  headers: Headers,
  options: { locales: readonly L[]; storageKey?: string },
) {
  const cookie = parseLocaleCookie(headers.get("cookie"), options);
  if (cookie) return { locale: cookie, source: "cookie" } as const;
  const header = parseAcceptLanguage(headers.get("accept-language"), options.locales);
  if (header) return { locale: header, source: "header" } as const;
}

export function resolveRequestLocale<Locale extends string>(
  request: Request | { readonly url: string; readonly headers: Headers },
  options: ResolveRequestLocaleOptions<Locale>,
): ResolvedRequestLocale<Locale> {
  const pathname = new URL(request.url, "http://localhost").pathname;
  const path =
    options.extractPathLocale && pathLocale(options.extractPathLocale(pathname), options.locales);
  const { locale, source } = path
    ? { locale: path, source: "path" as const }
    : (negotiate(request.headers, options) ?? {
        locale: options.defaultLocale,
        source: "default" as const,
      });

  return {
    locale,
    dir: getDirection(locale, createRtlSet(options.rtlLocales)),
    source,
    vary: path ? null : "Cookie, Accept-Language",
  };
}

export function getHtmlLocaleProps(
  locale: string,
  rtlLocales?: readonly string[],
): { lang: string; dir: Direction } {
  return {
    lang: locale,
    dir: getDirection(locale, createRtlSet(rtlLocales)),
  };
}
