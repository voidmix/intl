import {
  IntlMessageFormat,
  type FormatXMLElementFn,
  type Formats,
  type Formatters,
  type PrimitiveType,
} from "intl-messageformat";
import type { MessageLeaf, MessageTree } from "./types";

const MAX_INTL_CACHE_SIZE = 64;
const MAX_MESSAGE_CACHE_SIZE = 512;

function createLruCache<V>(maxSize: number) {
  const map = new Map<string, V>();
  return {
    getOrCreate(key: string, factory: () => V): V {
      let existing = map.get(key);
      if (existing !== undefined) {
        // Refresh recency for true O(1) LRU behavior
        map.delete(key);
        map.set(key, existing);
        return existing;
      }
      if (map.size >= maxSize) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
      existing = factory();
      map.set(key, existing);
      return existing;
    },
  };
}

const pluralRulesCache = createLruCache<Intl.PluralRules>(MAX_INTL_CACHE_SIZE);
const numberFormatCache = createLruCache<Intl.NumberFormat>(MAX_INTL_CACHE_SIZE);
const dateTimeFormatCache = createLruCache<Intl.DateTimeFormat>(MAX_INTL_CACHE_SIZE);
const relativeTimeFormatCache = createLruCache<Intl.RelativeTimeFormat>(MAX_INTL_CACHE_SIZE);
const listFormatCache = createLruCache<Intl.ListFormat>(MAX_INTL_CACHE_SIZE);
const messageFormatCache = createLruCache<IntlMessageFormat>(MAX_MESSAGE_CACHE_SIZE);

function stableOptionsKey(locales: Intl.LocalesArgument, options?: object): string {
  const loc = Array.isArray(locales)
    ? locales.map(String).join(",")
    : locales !== undefined
      ? String(locales)
      : "";
  if (!options) return loc;
  const entries = Object.entries(options)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (entries.length === 0) return loc;
  return `${loc}\0${JSON.stringify(entries)}`;
}

function createSharedIcuFormatters(defaultTimeZone?: string): Formatters {
  return {
    getNumberFormat(locales, opts) {
      return numberFormatCache.getOrCreate(
        stableOptionsKey(locales, opts),
        () => new Intl.NumberFormat(locales, opts as Intl.NumberFormatOptions | undefined),
      );
    },
    getDateTimeFormat(locales, opts) {
      const mergedOpts =
        defaultTimeZone && !opts?.timeZone
          ? { ...opts, timeZone: defaultTimeZone }
          : opts;
      return dateTimeFormatCache.getOrCreate(
        stableOptionsKey(locales, mergedOpts),
        () => new Intl.DateTimeFormat(locales, mergedOpts),
      );
    },
    getPluralRules(locales, opts) {
      return pluralRulesCache.getOrCreate(
        stableOptionsKey(locales, opts),
        () => new Intl.PluralRules(locales, opts),
      );
    },
  };
}

const icuFormattersCache = createLruCache<Formatters>(MAX_INTL_CACHE_SIZE);

function getSharedIcuFormatters(timeZone?: string): Formatters {
  return icuFormattersCache.getOrCreate(timeZone ?? "", () => createSharedIcuFormatters(timeZone));
}

export function lookupMessage(tree: MessageTree | undefined, key: string): MessageLeaf | undefined {
  if (!tree) return undefined;
  if (Object.hasOwn(tree, key)) {
    const direct = tree[key];
    if (typeof direct === "string") return direct;
  }

  const segments = key.split(".");
  let current: unknown = tree;
  for (const segment of segments) {
    if (!current || typeof current !== "object" || !Object.hasOwn(current, segment)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return typeof current === "string" ? current : undefined;
}

export interface FormatOptions {
  readonly formats?: Partial<Formats>;
  readonly formatsKey?: string;
  readonly timeZone?: string;
}

function getCompiledMessage(
  locale: string,
  template: string,
  ignoreTag: boolean,
  options?: FormatOptions,
): IntlMessageFormat {
  const formatsKey = options?.formatsKey ?? "";
  const tz = options?.timeZone ?? "";
  const cacheKey = `${locale}\0${ignoreTag ? "1" : "0"}\0${tz}\0${formatsKey}\0${template}`;
  return messageFormatCache.getOrCreate(
    cacheKey,
    () =>
      new IntlMessageFormat(template, locale, options?.formats, {
        ignoreTag,
        formatters: getSharedIcuFormatters(options?.timeZone),
      }),
  );
}

// Fast-path check: skips ICU parsing for static strings & ordinary English contractions ("Don't", "It's").
const PLAIN_ICU_SYNTAX = /[{}]|''|'[{}\#<>]/;
const RICH_ICU_SYNTAX = /[{}<>]|''|'[{}\#<>]/;

/**
 * Formats an ICU MessageFormat string to plain text.
 * Uses an O(1) zero-allocation fast path for static strings (including normal English apostrophes).
 */
export function formatMessage(
  locale: string,
  template: MessageLeaf,
  params?: Readonly<Record<string, PrimitiveType>>,
  options?: FormatOptions,
): string {
  if (!PLAIN_ICU_SYNTAX.test(template)) {
    return template;
  }
  const compiled = getCompiledMessage(locale, template, true, options);
  const result = compiled.format(params as Record<string, PrimitiveType> | undefined);
  return Array.isArray(result) ? result.join("") : String(result ?? "");
}

/**
 * Formats an ICU MessageFormat string with rich `<tag>...</tag>` element renderers
 * (powered natively by `intl-messageformat`, including tags nested inside `plural`/`select`).
 */
export function formatRichMessage<Node>(
  locale: string,
  template: MessageLeaf,
  values: Readonly<Record<string, PrimitiveType | Node | FormatXMLElementFn<Node>>>,
  options?: FormatOptions,
): string | Node | Array<string | Node> {
  if (!RICH_ICU_SYNTAX.test(template)) {
    return template;
  }
  const compiled = getCompiledMessage(locale, template, false, options);
  return compiled.format<Node>(
    values as Record<string, PrimitiveType | Node | FormatXMLElementFn<Node>>,
  );
}

export interface IntlFormatters {
  number(value: number, options?: Intl.NumberFormatOptions): string;
  date(value: Date | number | string, options?: Intl.DateTimeFormatOptions): string;
  relativeTime(
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    options?: Intl.RelativeTimeFormatOptions,
  ): string;
  list(values: Iterable<string>, options?: Intl.ListFormatOptions): string;
}

export function createIntlFormatters(locale: string, defaultTimeZone?: string): IntlFormatters {
  return {
    number(value, options) {
      const formatter = numberFormatCache.getOrCreate(
        stableOptionsKey(locale, options),
        () => new Intl.NumberFormat(locale, options),
      );
      return formatter.format(value);
    },
    date(value, options) {
      const date = value instanceof Date ? value : new Date(value);
      const merged =
        defaultTimeZone && !options?.timeZone
          ? { ...options, timeZone: defaultTimeZone }
          : options;
      const formatter = dateTimeFormatCache.getOrCreate(
        stableOptionsKey(locale, merged),
        () => new Intl.DateTimeFormat(locale, merged),
      );
      return formatter.format(date);
    },
    relativeTime(value, unit, options) {
      const formatter = relativeTimeFormatCache.getOrCreate(
        stableOptionsKey(locale, options),
        () => new Intl.RelativeTimeFormat(locale, options),
      );
      return formatter.format(value, unit);
    },
    list(values, options) {
      const formatter = listFormatCache.getOrCreate(
        stableOptionsKey(locale, options),
        () => new Intl.ListFormat(locale, options),
      );
      return formatter.format(values);
    },
  };
}
