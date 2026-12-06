import type { Formats, PrimitiveType } from "intl-messageformat";
import {
  createIntlFormatters,
  formatMessage,
  formatRichMessage,
  lookupMessage,
  type FormatOptions,
  type IntlFormatters,
} from "./format";
import { getDirection, matchLocale } from "./locale-utils";
import type {
  Direction,
  LoadedNamespaces,
  LookupMessage,
  LookupSubtree,
  MessageKey,
  MessageLeaf,
  MessageLoader,
  MessagePrefix,
  MessageTree,
  NamespaceLoaders,
  NamespaceSchemas,
  NamespacesConfig,
  Translator,
  TranslatorArgs,
} from "./types";

export {
  createIntlFormatters,
  formatMessage,
  formatRichMessage,
  lookupMessage,
  type FormatOptions,
  type IntlFormatters,
} from "./format";
export {
  readErrorCode,
  readErrorDetails,
  translateErrorCode,
  translateKnownErrorCode,
  type ErrorCodeMap,
  type ErrorTranslator,
  type LocalizedErrorDetails,
  type SafeErrorValues,
} from "./errors";
export { getDirection, matchLocale } from "./locale-utils";
export { parseMarkup, parseMarkupDetailed, stripMarkup, type ParseMarkupResult } from "./markup";
export type * from "./types";

export interface MissingKeyInfo<Locale extends string> {
  readonly locale: Locale;
  readonly namespace: string;
  readonly key: string;
}

export interface FormatErrorInfo<Locale extends string> {
  readonly locale: Locale;
  readonly namespace: string;
  readonly key: string;
  readonly template: string;
}

export interface I18nPayload<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
> {
  readonly locale: Locale;
  readonly dir: Direction;
  readonly messages: LoadedNamespaces<Schemas>;
}

export interface CreateTranslatorOptions<Prefix extends string | undefined = undefined> {
  readonly prefix?: Prefix;
  readonly timeZone?: string;
}

export interface I18nInstance<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
> {
  readonly locales: readonly Locale[];
  readonly defaultLocale: Locale;
  readonly namespaceNames: readonly (keyof Schemas & string)[];
  readonly formats?: Partial<Formats>;
  readonly formatsKey: string;
  readonly timeZone?: string;
  readonly handleError: (error: unknown, info: FormatErrorInfo<Locale>) => string;
  isLocale(value: unknown): value is Locale;
  matchLocale(tag: string | null | undefined): Locale | undefined;
  getDir(locale: Locale | string): Direction;
  load<NS extends keyof Schemas & string = keyof Schemas & string>(
    locale: Locale,
    namespaces?: readonly NS[],
  ): Promise<I18nPayload<Locale, Schemas>>;
  /**
   * Fire-and-forget preloading (e.g. on hover/focus of a language menu item)
   * so switching locales becomes instant. Errors are safely swallowed.
   */
  preload<NS extends keyof Schemas & string = keyof Schemas & string>(
    locale: Locale,
    namespaces?: readonly NS[],
  ): void;
  getCached<NS extends keyof Schemas & string>(
    locale: Locale,
    namespace: NS,
  ): MessageTree | undefined;
  prime(locale: Locale, loaded: LoadedNamespaces<Schemas>): void;
  createTranslator<NS extends keyof Schemas & string>(
    locale: Locale,
    namespace: NS,
    messages: LoadedNamespaces<Schemas>,
    fallbackMessages?: LoadedNamespaces<Schemas>,
    options?: CreateTranslatorOptions<undefined>,
  ): Translator<Schemas[NS]>;
  createTranslator<
    NS extends keyof Schemas & string,
    Prefix extends MessagePrefix<Schemas[NS]>,
  >(
    locale: Locale,
    namespace: NS,
    messages: LoadedNamespaces<Schemas>,
    fallbackMessages: LoadedNamespaces<Schemas> | undefined,
    options: CreateTranslatorOptions<Prefix> & { readonly prefix: Prefix },
  ): Translator<LookupSubtree<Schemas[NS], Prefix>>;
  createFormatters(locale: Locale, timeZone?: string): IntlFormatters;
  clearCache(): void;
}

interface BaseI18nOptions<Locale extends string, DefaultLocale extends Locale> {
  readonly locales: readonly Locale[];
  readonly defaultLocale: DefaultLocale;
  readonly rtlLocales?: readonly string[];
  /**
   * Optional default IANA time zone (e.g. `"UTC"`, `"Asia/Shanghai"`) applied to all
   * ICU `{d, date}` / `{t, time}` messages and `format.date()` calls to prevent SSR
   * hydration mismatches between server and browser time zones.
   */
  readonly timeZone?: string;
  /**
   * Optional custom named ICU formats (e.g. `{ number: { usd: { style: "currency", currency: "USD" } } }`)
   * usable inside ICU strings as `{price, number, usd}`.
   */
  readonly formats?: Partial<Formats>;
  /**
   * Optional per-locale fallback chain checked before `defaultLocale`
   * (e.g. `{ "zh-HK": ["zh-TW", "zh"] }`).
   */
  readonly fallbackLocales?: Partial<Record<Locale, readonly Locale[]>>;
  /**
   * Optional callback invoked when a key cannot be found in the active or fallback catalogs.
   * Returning a string overrides the rendered fallback (defaults to the key itself).
   */
  readonly onMissingKey?: (info: MissingKeyInfo<Locale>) => string | void;
  /**
   * Optional callback invoked when ICU formatting fails at runtime (e.g. malformed message or invalid value).
   * Returning a string overrides the fallback (defaults to the raw template so UI never crashes).
   */
  readonly onError?: (error: Error, info: FormatErrorInfo<Locale>) => string | void;
}

export interface MultiNamespaceI18nOptions<
  Locale extends string,
  DefaultLocale extends Locale,
  Namespaces extends NamespacesConfig<Locale>,
> extends BaseI18nOptions<Locale, DefaultLocale> {
  readonly namespaces: Namespaces;
  readonly messages?: never;
}

export interface SingleNamespaceI18nOptions<
  Locale extends string,
  DefaultLocale extends Locale,
  Messages extends NamespaceLoaders<Locale>,
> extends BaseI18nOptions<Locale, DefaultLocale> {
  readonly messages: Messages;
  readonly namespaces?: never;
}

export function createI18n<
  const Locale extends string,
  const DefaultLocale extends Locale,
  const Namespaces extends NamespacesConfig<Locale>,
>(
  options: MultiNamespaceI18nOptions<Locale, DefaultLocale, Namespaces>,
): I18nInstance<Locale, NamespaceSchemas<Locale, DefaultLocale, Namespaces>>;

export function createI18n<
  const Locale extends string,
  const DefaultLocale extends Locale,
  const Messages extends NamespaceLoaders<Locale>,
>(
  options: SingleNamespaceI18nOptions<Locale, DefaultLocale, Messages>,
): I18nInstance<Locale, NamespaceSchemas<Locale, DefaultLocale, { readonly default: Messages }>>;

export function createI18n<
  Locale extends string,
  DefaultLocale extends Locale,
  Schemas extends Record<string, MessageTree>,
>(
  options:
    | MultiNamespaceI18nOptions<Locale, DefaultLocale, NamespacesConfig<Locale>>
    | SingleNamespaceI18nOptions<Locale, DefaultLocale, NamespaceLoaders<Locale>>,
): I18nInstance<Locale, Schemas> {
  const locales = options.locales;
  const defaultLocale = options.defaultLocale;
  const defaultTimeZone = options.timeZone;
  const formats = options.formats;
  const formatsKey = formats ? JSON.stringify(formats) : "";
  const fallbackLocales = options.fallbackLocales;
  const onMissingKey = options.onMissingKey;
  const onError = options.onError;
  const localeSet = new Set<string>(locales);
  const rtlSet = options.rtlLocales
    ? new Set(options.rtlLocales.map((l) => l.toLowerCase()))
    : undefined;

  const namespaces: Record<string, Record<string, MessageLoader<MessageTree>>> =
    "namespaces" in options && options.namespaces
      ? (options.namespaces as Record<string, Record<string, MessageLoader<MessageTree>>>)
      : { default: options.messages as Record<string, MessageLoader<MessageTree>> };

  const namespaceNames = Object.keys(namespaces) as (keyof Schemas & string)[];
  const cache = new Map<string, MessageTree>();
  const inflight = new Map<string, Promise<MessageTree>>();

  const cacheKey = (locale: string, ns: string) => `${locale}\0${ns}`;

  function isLocale(value: unknown): value is Locale {
    return typeof value === "string" && localeSet.has(value);
  }

  function getDir(locale: Locale | string): Direction {
    return getDirection(locale, rtlSet);
  }

  function handleError(error: unknown, info: FormatErrorInfo<Locale>): string {
    const err = error instanceof Error ? error : new Error(String(error));
    const override = onError?.(err, info);
    return typeof override === "string" ? override : info.template;
  }

  function getCached<NS extends keyof Schemas & string>(
    locale: Locale,
    namespace: NS,
  ): MessageTree | undefined {
    const key = cacheKey(locale, namespace);
    const existing = cache.get(key);
    if (existing) return existing;
    const loader = namespaces[namespace]?.[locale];
    if (loader && typeof loader !== "function") {
      cache.set(key, loader);
      return loader;
    }
    return undefined;
  }

  async function loadSingle(locale: Locale, namespace: string): Promise<MessageTree> {
    const key = cacheKey(locale, namespace);
    const cached = cache.get(key);
    if (cached) return cached;

    const existingPromise = inflight.get(key);
    if (existingPromise) return existingPromise;

    const loader = namespaces[namespace]?.[locale];
    if (!loader) {
      throw new Error(
        `@voidmix/intl: missing loader for namespace "${namespace}" and locale "${locale}"`,
      );
    }

    if (typeof loader !== "function") {
      cache.set(key, loader);
      return loader;
    }

    const promise = Promise.resolve()
      .then(() => loader())
      .then((catalog) => {
        cache.set(key, catalog);
        inflight.delete(key);
        return catalog;
      })
      .catch((error) => {
        inflight.delete(key);
        throw error;
      });

    inflight.set(key, promise);
    return promise;
  }

  async function load<NS extends keyof Schemas & string = keyof Schemas & string>(
    locale: Locale,
    requested?: readonly NS[],
  ): Promise<I18nPayload<Locale, Schemas>> {
    const targets: readonly string[] = requested ?? namespaceNames;
    const entries = await Promise.all(
      targets.map(async (ns) => [ns, await loadSingle(locale, ns)] as const),
    );
    const loaded: Record<string, MessageTree> = {};
    for (const [ns, catalog] of entries) {
      loaded[ns] = catalog;
    }
    return {
      locale,
      dir: getDir(locale),
      messages: loaded as LoadedNamespaces<Schemas>,
    };
  }

  function preload<NS extends keyof Schemas & string = keyof Schemas & string>(
    locale: Locale,
    requested?: readonly NS[],
  ): void {
    if (!isLocale(locale)) return;
    void load(locale, requested).catch(() => undefined);
  }

  function prime(locale: Locale, loaded: LoadedNamespaces<Schemas>) {
    for (const [ns, catalog] of Object.entries(loaded)) {
      if (catalog) {
        cache.set(cacheKey(locale, ns), catalog);
      }
    }
  }

  function createTranslator(
    locale: Locale,
    namespace: keyof Schemas & string,
    messages: LoadedNamespaces<Schemas>,
    fallbackMessages?: LoadedNamespaces<Schemas>,
    translatorOptions?: CreateTranslatorOptions<string | undefined>,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Translator<any> {
    const primaryTree = messages[namespace] ?? getCached(locale, namespace);
    const fallbackChain: MessageTree[] = [];
    const configuredFallbacks = fallbackLocales?.[locale];
    if (configuredFallbacks) {
      for (const fbLocale of configuredFallbacks) {
        if (fbLocale === locale) continue;
        const tree = getCached(fbLocale, namespace);
        if (tree) fallbackChain.push(tree);
      }
    }
    const explicitFallback = fallbackMessages?.[namespace];
    if (explicitFallback) {
      fallbackChain.push(explicitFallback);
    } else if (locale !== defaultLocale) {
      const defaultTree = getCached(defaultLocale, namespace);
      if (defaultTree) fallbackChain.push(defaultTree);
    }

    const prefix = translatorOptions?.prefix;
    const formatOpts: FormatOptions = {
      formats,
      formatsKey,
      timeZone: translatorOptions?.timeZone ?? defaultTimeZone,
    };

    const fullKey = (key: string) => (prefix ? `${prefix}.${key}` : key);

    const resolveLeaf = (key: string): MessageLeaf | undefined => {
      const resolvedKey = fullKey(key);
      const primary = lookupMessage(primaryTree, resolvedKey);
      if (primary !== undefined) return primary;
      for (const tree of fallbackChain) {
        const found = lookupMessage(tree, resolvedKey);
        if (found !== undefined) return found;
      }
      return undefined;
    };

    const t = ((key: string, params?: Readonly<Record<string, PrimitiveType>>): string => {
      const leaf = resolveLeaf(key);
      const resolvedKey = fullKey(key);
      if (leaf === undefined) {
        const override = onMissingKey?.({ locale, namespace, key: resolvedKey });
        return typeof override === "string" ? override : resolvedKey;
      }
      try {
        return formatMessage(locale, leaf, params, formatOpts);
      } catch (err) {
        return handleError(err, { locale, namespace, key: resolvedKey, template: leaf });
      }
    }) as unknown as Translator<MessageTree>;

    t.has = (key: string) => resolveLeaf(key) !== undefined;
    t.raw = (key: string) => resolveLeaf(key);

    return t;
  }

  return {
    locales,
    defaultLocale,
    namespaceNames,
    formats,
    formatsKey,
    timeZone: defaultTimeZone,
    handleError,
    isLocale,
    matchLocale: (tag) => matchLocale(tag, locales),
    getDir,
    load,
    preload,
    getCached,
    prime,
    createTranslator: createTranslator as I18nInstance<Locale, Schemas>["createTranslator"],
    createFormatters: (locale, tz) => createIntlFormatters(locale, tz ?? defaultTimeZone),
    clearCache: () => {
      cache.clear();
      inflight.clear();
    },
  };
}
