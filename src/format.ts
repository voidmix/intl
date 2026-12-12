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

const immutableKeys = new WeakMap<object, string>();
function stableOptionsKey(locales: Intl.LocalesArgument, options?: object): string {
  const loc = Array.isArray(locales)
    ? locales.map(String).join(",")
    : locales !== undefined
      ? String(locales)
      : "";
  if (!options) return loc;
  const cached = immutableKeys.get(options);
  if (cached !== undefined) return loc + cached;
  const entries = Object.entries(options)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const suffix = entries.length ? "\0" + JSON.stringify(entries) : "";
  if (Object.isFrozen(options) && entries.every(([, value]) => typeof value !== "object"))
    immutableKeys.set(options, suffix);
  return loc + suffix;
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
        defaultTimeZone && !opts?.timeZone ? { ...opts, timeZone: defaultTimeZone } : opts;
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

  let current: unknown = tree;
  let start = 0;
  while (true) {
    const end = key.indexOf(".", start);
    const segment = end === -1 ? key.slice(start) : key.slice(start, end);
    if (!current || typeof current !== "object" || !Object.hasOwn(current, segment))
      return undefined;
    current = (current as Record<string, unknown>)[segment];
    if (end === -1) break;
    start = end + 1;
  }
  return typeof current === "string" ? current : undefined;
}

export interface FormatOptions {
  readonly formats?: Partial<Formats>;
  readonly formatsKey?: string;
  readonly timeZone?: string;
}

export interface PrecompiledMessage {
  locale: string;
  template: string;
  rich: boolean;
  ast: ReturnType<IntlMessageFormat["getAst"]>;
}

/** JSON-serializable ICU AST. Precompile separately for plain and rich rendering. */
export function precompileMessage(
  locale: string,
  template: string,
  rich = false,
): PrecompiledMessage {
  const ast = new IntlMessageFormat(template, locale, undefined, { ignoreTag: !rich }).getAst();
  return { locale, template, rich, ast };
}

function getCompiledMessage(
  locale: string,
  input: string | PrecompiledMessage,
  ignoreTag: boolean,
  options?: FormatOptions,
): IntlMessageFormat {
  if (typeof input !== "string" && (input.locale !== locale || input.rich === ignoreTag))
    throw new TypeError("Precompiled ICU locale or rendering mode mismatch");
  const template = typeof input === "string" ? input : input.template;
  const formatsKey =
    options?.formatsKey ?? (options?.formats ? JSON.stringify(options.formats) : "");
  const tz = options?.timeZone ?? "";
  const cacheKey = `${locale}\0${ignoreTag ? "1" : "0"}\0${tz}\0${formatsKey}\0${template}`;
  return messageFormatCache.getOrCreate(
    cacheKey,
    () =>
      new IntlMessageFormat(
        typeof input === "string" ? input : input.ast,
        locale,
        options?.formats,
        {
          ignoreTag,
          formatters: getSharedIcuFormatters(options?.timeZone),
        },
      ),
  );
}

// Fast-path check: skips ICU parsing for static strings & ordinary English contractions ("Don't", "It's").
const PLAIN_ICU_SYNTAX = /[{}]|''|'[{}\#<>]/;
const RICH_ICU_SYNTAX = /[{}<>]|''|'[{}\#<>]/;

/**
 * Formats an ICU MessageFormat string to plain text.
 * Uses a fast path that skips ICU compilation for static strings (including normal English apostrophes).
 */
export function formatMessage(
  locale: string,
  template: MessageLeaf | PrecompiledMessage,
  params?: Readonly<Record<string, PrimitiveType>>,
  options?: FormatOptions,
): string {
  if (typeof template === "string" && !PLAIN_ICU_SYNTAX.test(template)) {
    return template;
  }
  const compiled = getCompiledMessage(locale, template, true, options);
  const result = compiled.format(params);
  return Array.isArray(result) ? result.join("") : String(result ?? "");
}

/**
 * Formats an ICU MessageFormat string with rich `<tag>...</tag>` element renderers
 * (powered natively by `intl-messageformat`, including tags nested inside `plural`/`select`).
 */
export function formatRichMessage<Node>(
  locale: string,
  template: MessageLeaf | PrecompiledMessage,
  values: Readonly<Record<string, PrimitiveType | Node | FormatXMLElementFn<Node>>>,
  options?: FormatOptions,
): string | Node | Array<string | Node> {
  if (typeof template === "string" && !RICH_ICU_SYNTAX.test(template)) {
    return template;
  }
  const compiled = getCompiledMessage(locale, template, false, options);
  return compiled.format<Node>(values);
}

type Instant = Date | number | string;
type DurationUnit =
  | "year"
  | "month"
  | "week"
  | "day"
  | "hour"
  | "minute"
  | "second"
  | "millisecond"
  | "microsecond"
  | "nanosecond";
export type Duration = Partial<Record<`${DurationUnit}s`, number>>;
export interface DurationOptions {
  style?: "long" | "short" | "narrow" | "digital";
  fractionalDigits?: number;
}
type NativeDuration = { format(value: Duration): string };
const durationCache = createLruCache<NativeDuration>(MAX_INTL_CACHE_SIZE);
const namesCache = createLruCache<Intl.DisplayNames>(MAX_INTL_CACHE_SIZE);
const periods = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["week", 7 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
] as const;
const asDate = (v: Instant) => (v instanceof Date ? v : new Date(v));
export type IntlFormatters = ReturnType<typeof createIntlFormatters>;

export function createIntlFormatters(locale: string, defaultTimeZone?: string) {
  const shared = getSharedIcuFormatters(defaultTimeZone);
  const number = (value: number, options?: Intl.NumberFormatOptions) =>
    shared.getNumberFormat(locale, options).format(value);
  const relativeTime = (
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    options?: Intl.RelativeTimeFormatOptions,
  ) =>
    relativeTimeFormatCache
      .getOrCreate(
        stableOptionsKey(locale, options),
        () => new Intl.RelativeTimeFormat(locale, options),
      )
      .format(value, unit);
  const list = (values: Iterable<string>, options?: Intl.ListFormatOptions) =>
    listFormatCache
      .getOrCreate(stableOptionsKey(locale, options), () => new Intl.ListFormat(locale, options))
      .format(values);
  return {
    number,
    list,
    relativeTime,
    currency: (value: number, currency: string, options?: Intl.NumberFormatOptions) =>
      number(value, { ...options, style: "currency", currency }),
    percent: (value: number, options?: Intl.NumberFormatOptions) =>
      number(value, { ...options, style: "percent" }),
    compact: (value: number, options?: Intl.NumberFormatOptions) =>
      number(value, { ...options, notation: "compact" }),
    unit: (value: number, unit: string, options?: Intl.NumberFormatOptions) =>
      number(value, { ...options, style: "unit", unit }),
    numberToParts: (value: number, options?: Intl.NumberFormatOptions) =>
      shared.getNumberFormat(locale, options).formatToParts(value),
    date: (value: Instant, options?: Intl.DateTimeFormatOptions) =>
      shared.getDateTimeFormat(locale, options).format(asDate(value)),
    dateToParts: (value: Instant, options?: Intl.DateTimeFormatOptions) =>
      shared.getDateTimeFormat(locale, options).formatToParts(asDate(value)),
    numberRange(start: number, end: number, options?: Intl.NumberFormatOptions) {
      const fmt = shared.getNumberFormat(locale, options) as Intl.NumberFormat & {
        formatRange?(a: number, b: number): string;
      };
      return fmt.formatRange?.(start, end) ?? `${fmt.format(start)}–${fmt.format(end)}`;
    },
    dateRange(start: Instant, end: Instant, options?: Intl.DateTimeFormatOptions) {
      const fmt = shared.getDateTimeFormat(locale, options);
      const a = asDate(start),
        b = asDate(end);
      return fmt.formatRange?.(a, b) ?? `${fmt.format(a)}–${fmt.format(b)}`;
    },
    relative(
      value: Instant,
      { now = Date.now(), ...options }: Intl.RelativeTimeFormatOptions & { now?: Instant } = {},
    ) {
      const delta = (asDate(value).getTime() - asDate(now).getTime()) / 1000;
      const [unit, seconds] = periods.find(([, size]) => Math.abs(delta) >= size) ?? periods[6];
      return relativeTime(Math.sign(delta) * Math.round(Math.abs(delta) / seconds), unit, options);
    },
    plural: (value: number, options?: Intl.PluralRulesOptions) =>
      shared.getPluralRules(locale, options).select(value),
    displayName(
      code: string,
      type: Intl.DisplayNamesOptions["type"],
      options?: Omit<Intl.DisplayNamesOptions, "type">,
    ) {
      if (!Intl.DisplayNames) return code;
      const opts = { ...options, type };
      return (
        namesCache
          .getOrCreate(stableOptionsKey(locale, opts), () => new Intl.DisplayNames(locale, opts))
          .of(code) ?? code
      );
    },
    duration(value: Duration, options: DurationOptions = {}) {
      const Native = (
        Intl as {
          DurationFormat?: new (locale: string, options: DurationOptions) => NativeDuration;
        }
      ).DurationFormat;
      if (Native)
        return durationCache
          .getOrCreate(stableOptionsKey(locale, options), () => new Native(locale, options))
          .format(value);
      // Older engines lack DurationFormat. Fall back to a localized unit list.
      const parts: string[] = [];
      for (const unit of [
        "year",
        "month",
        "week",
        "day",
        "hour",
        "minute",
        "second",
        "millisecond",
        "microsecond",
        "nanosecond",
      ] as const) {
        const amount = value[`${unit}s`];
        if (!amount) continue;
        if (unit === "microsecond" || unit === "nanosecond") {
          parts.push(number(amount) + (unit === "microsecond" ? " μs" : " ns"));
        } else {
          parts.push(
            number(amount, {
              style: "unit",
              unit,
              unitDisplay: options.style === "digital" ? "short" : options.style,
            }),
          );
        }
      }
      return parts.length
        ? list(parts, { type: "unit" })
        : number(0, { style: "unit", unit: "second" });
    },
  };
}
