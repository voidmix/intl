import { getDirection, matchLocale } from "./locale-utils";
import type { Direction } from "./types";

export { getDirection, matchLocale } from "./locale-utils";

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
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      // Keep raw token on malformed percent-encoding.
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
  const candidates = header
    .split(",")
    .map((entry, index) => {
      const [rawTag, ...params] = entry.trim().split(";");
      const tag = rawTag?.trim() ?? "";
      let q = 1;
      for (const param of params) {
        const [k, v] = param.trim().split("=");
        if (k?.trim().toLowerCase() === "q" && v !== undefined) {
          const parsed = Number.parseFloat(v.trim());
          if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 1) {
            q = parsed;
          }
        }
      }
      return { tag, q, index };
    })
    .filter((item) => item.tag.length > 0 && item.tag !== "*" && item.q > 0)
    .sort((a, b) => (b.q !== a.q ? b.q - a.q : a.index - b.index));

  for (const { tag } of candidates) {
    const matched = matchLocale(tag, locales);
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

export function stripLocaleFromPathname<Locale extends string>(
  pathname: string,
  locales: readonly Locale[],
): { readonly locale: Locale | undefined; readonly pathname: string } {
  const normalized = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const first = extractLeadingPathLocale(normalized);
  if (!first) return { locale: undefined, pathname: "/" };

  const exact = locales.find((l) => l.toLowerCase() === first.toLowerCase());
  if (!exact) return { locale: undefined, pathname: normalized };

  const rest = normalized.slice(1 + first.length);
  return {
    locale: exact,
    pathname: rest.length === 0 ? "/" : rest.startsWith("/") ? rest : `/${rest}`,
  };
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
  const cookieLocale = parseLocaleCookie(headers.get("cookie"), {
    locales: options.locales,
    storageKey: options.storageKey,
  });
  if (cookieLocale) return cookieLocale;

  return parseAcceptLanguage(headers.get("accept-language"), options.locales);
}

export function resolveRequestLocale<Locale extends string>(
  request: Request | { readonly url: string; readonly headers: Headers },
  options: ResolveRequestLocaleOptions<Locale>,
): ResolvedRequestLocale<Locale> {
  const rtlSet = options.rtlLocales
    ? new Set(options.rtlLocales.map((l) => l.toLowerCase()))
    : undefined;

  const pathname = new URL(request.url, "http://localhost").pathname;
  if (options.extractPathLocale) {
    const pathCandidate = options.extractPathLocale(pathname);
    const pathLocale = matchLocale(pathCandidate, options.locales);
    if (pathLocale) {
      return {
        locale: pathLocale,
        dir: getDirection(pathLocale, rtlSet),
        source: "path",
        vary: null,
      };
    }
  }

  const cookieLocale = parseLocaleCookie(request.headers.get("cookie"), {
    locales: options.locales,
    storageKey: options.storageKey,
  });
  if (cookieLocale) {
    return {
      locale: cookieLocale,
      dir: getDirection(cookieLocale, rtlSet),
      source: "cookie",
      vary: "Cookie, Accept-Language",
    };
  }

  const headerLocale = parseAcceptLanguage(
    request.headers.get("accept-language"),
    options.locales,
  );
  if (headerLocale) {
    return {
      locale: headerLocale,
      dir: getDirection(headerLocale, rtlSet),
      source: "header",
      vary: "Cookie, Accept-Language",
    };
  }

  return {
    locale: options.defaultLocale,
    dir: getDirection(options.defaultLocale, rtlSet),
    source: "default",
    vary: "Cookie, Accept-Language",
  };
}

export function getHtmlLocaleProps(
  locale: string,
  rtlLocales?: readonly string[],
): { lang: string; dir: Direction } {
  const rtlSet = rtlLocales ? new Set(rtlLocales.map((l) => l.toLowerCase())) : undefined;
  return {
    lang: locale,
    dir: getDirection(locale, rtlSet),
  };
}
