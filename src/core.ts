import { createCatalogCache, type LoadingPolicy, type LoadOptions, type I18nEvent } from "./cache";
export type { CacheOptions, LoadOptions, LoadingPolicy, LoadErrorInfo, I18nEvent } from "./cache";
import type { Formats, PrimitiveType } from "intl-messageformat";
import {
  createIntlFormatters,
  formatMessage,
  lookupMessage,
  type FormatOptions,
  type IntlFormatters,
} from "./format";
import { createRtlSet, getDirection, matchLocale } from "./locale-utils";
import type {
  Direction,
  LoadedNamespaces,
  LoaderContext,
  LocaleMessages,
  LookupSubtree,
  MessagePrefix,
  MessageTree,
  NamespaceLoaders,
  NamespaceSchemas,
  NamespacesConfig,
  Translator,
  TranslatorArgs,
  LookupMessage,
  MessageKey,
} from "./types";

export * from "./format";
export * from "./errors";
export * from "./markup";
export { getDirection, matchLocale };
export type * from "./types";

export function defineMessages<const T extends MessageTree>(messages: T): T {
  return messages;
}

type ExactLocale<Base, Target> = {
  [K in keyof Target]: K extends keyof Base
    ? Base[K] extends MessageTree
      ? ExactLocale<Base[K], Target[K]>
      : string
    : never;
};

export function defineLocale<Base extends MessageTree>() {
  return <const T extends LocaleMessages<Base>>(messages: T & ExactLocale<Base, T>): T => messages;
}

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

export interface I18nPayload<Locale extends string, Schemas extends Record<string, MessageTree>> {
  readonly locale: Locale;
  readonly dir: Direction;
  readonly messages: LoadedNamespaces<Schemas>;
  /** Hydrate alongside messages, including any available cache-only fallbacks. */
  readonly fallbackMessages?: Partial<Record<Locale, LoadedNamespaces<Schemas>>>;
}

export interface CreateTranslatorOptions<Prefix extends string | undefined = undefined> {
  readonly prefix?: Prefix;
  /** Restrict resolution to the supplied payload, even on a warm server. */
  readonly snapshot?: boolean;
  readonly overrides?: readonly MessageTree[];
  readonly fallbackMessages?: Readonly<
    Record<string, Readonly<Record<string, MessageTree | undefined>> | undefined>
  >;
  readonly timeZone?: string;
}

export interface I18nInstance<Locale extends string, Schemas extends Record<string, MessageTree>> {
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
    options?: LoadOptions,
  ): Promise<I18nPayload<Locale, Schemas>>;
  subscribe(listener: (event: I18nEvent<Locale>) => void): () => void;
  invalidate(locale: Locale, namespaces?: readonly (keyof Schemas & string)[]): void;
  getTranslator<NS extends keyof Schemas & string>(
    locale: Locale,
    namespace: NS,
  ): Promise<Translator<Schemas[NS]>>;
  getTranslator<NS extends keyof Schemas & string, P extends MessagePrefix<Schemas[NS]>>(
    locale: Locale,
    namespace: NS,
    prefix: P,
  ): Promise<Translator<LookupSubtree<Schemas[NS], P>>>;
  translate<NS extends keyof Schemas & string, K extends MessageKey<Schemas[NS]>>(
    locale: Locale,
    namespace: NS,
    key: K,
    ...args: TranslatorArgs<LookupMessage<Schemas[NS], K>>
  ): Promise<string>;
  reload<NS extends keyof Schemas & string = keyof Schemas & string>(
    locale: Locale,
    namespaces?: readonly NS[],
    options?: LoadOptions,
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
  /** The primary catalog and all eager fallbacks are synchronously available. */
  isLoaded<NS extends keyof Schemas & string>(locale: Locale, namespace: NS): boolean;
  prime(locale: Locale, loaded: LoadedNamespaces<Schemas>): void;
  createTranslator<NS extends keyof Schemas & string>(
    locale: Locale,
    namespace: NS,
    messages: LoadedNamespaces<Schemas>,
    fallbackMessages?: LoadedNamespaces<Schemas>,
    options?: CreateTranslatorOptions<undefined>,
  ): Translator<Schemas[NS]>;
  createTranslator<NS extends keyof Schemas & string, Prefix extends MessagePrefix<Schemas[NS]>>(
    locale: Locale,
    namespace: NS,
    messages: LoadedNamespaces<Schemas>,
    fallbackMessages: LoadedNamespaces<Schemas> | undefined,
    options: CreateTranslatorOptions<Prefix> & { readonly prefix: Prefix },
  ): Translator<LookupSubtree<Schemas[NS], Prefix>>;
  createFormatters(locale: Locale, timeZone?: string): IntlFormatters;
  clearCache(): void;
}

interface BaseI18nOptions<
  Locale extends string,
  DefaultLocale extends Locale,
> extends LoadingPolicy<Locale> {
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
  /** Load the fallback chain with each namespace. Defaults to eager for configured chains. */
  readonly fallbackLoading?: "cached" | "eager";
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

// Infer the literal return type of import(...).then(...) before validating it.
// A contextual Promise<MessageTree> would erase all nested keys and ICU types.
type LoaderInputs<Locale extends string> = Readonly<
  Record<Locale, MessageTree | ((context: LoaderContext) => unknown)>
>;
type NamespaceInputs<Locale extends string> = Readonly<Record<string, LoaderInputs<Locale>>>;

export interface MultiNamespaceI18nOptions<
  Locale extends string,
  DefaultLocale extends Locale,
  Namespaces extends NamespaceInputs<Locale>,
> extends BaseI18nOptions<Locale, DefaultLocale> {
  readonly namespaces: Namespaces & NamespacesConfig<Locale>;
  readonly messages?: never;
}

export interface SingleNamespaceI18nOptions<
  Locale extends string,
  DefaultLocale extends Locale,
  Messages extends LoaderInputs<Locale>,
> extends BaseI18nOptions<Locale, DefaultLocale> {
  readonly messages: Messages & NamespaceLoaders<Locale>;
  readonly namespaces?: never;
}

export function createI18n<
  const Locale extends string,
  const DefaultLocale extends Locale,
  const Namespaces extends NamespaceInputs<Locale>,
>(
  options: MultiNamespaceI18nOptions<Locale, DefaultLocale, Namespaces>,
): I18nInstance<Locale, NamespaceSchemas<Locale, DefaultLocale, Namespaces>>;

export function createI18n<
  const Locale extends string,
  const DefaultLocale extends Locale,
  const Messages extends LoaderInputs<Locale>,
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
  if (!locales.includes(defaultLocale))
    throw new RangeError("defaultLocale must be a configured locale");
  const defaultTimeZone = options.timeZone;
  const formats = options.formats;
  const formatsKey = formats ? JSON.stringify(formats) : "";
  const fallbackLocales = options.fallbackLocales;
  const onMissingKey = options.onMissingKey;
  const onError = options.onError;
  const localeSet = new Set<string>(locales);
  const rtlSet = createRtlSet(options.rtlLocales);

  const namespaces: NamespacesConfig<Locale> = options.namespaces ?? { default: options.messages };

  const namespaceNames = Object.keys(namespaces) as (keyof Schemas & string)[];
  const listeners = new Set<(event: I18nEvent<Locale>) => void>();
  function emit(event: I18nEvent<Locale>) {
    for (const listener of listeners) {
      try {
        const result: unknown = listener(event);
        if (result) void Promise.resolve(result).catch(() => undefined);
      } catch {
        /* Observers cannot change translation results. */
      }
    }
  }
  const cache = createCatalogCache(options, findLoader, emit);
  const getCached = cache.peek;

  function isLocale(value: unknown): value is Locale {
    return typeof value === "string" && localeSet.has(value);
  }

  function getDir(locale: Locale | string): Direction {
    return getDirection(locale, rtlSet);
  }

  function handleError(error: unknown, info: FormatErrorInfo<Locale>): string {
    const err = error instanceof Error ? error : new Error(String(error));
    emit({ type: "formatError", locale: info.locale, namespace: info.namespace, key: info.key });
    const override = onError?.(err, info);
    return typeof override === "string" ? override : info.template;
  }

  function findLoader(locale: Locale, namespace: string) {
    const loaders = Object.hasOwn(namespaces, namespace) ? namespaces[namespace] : undefined;
    return loaders && Object.hasOwn(loaders, locale) ? loaders[locale] : undefined;
  }

  function fallbackChain(locale: Locale): Locale[] {
    const ordered = new Set(fallbackLocales?.[locale]);
    ordered.add(defaultLocale);
    ordered.delete(locale);
    return [...ordered];
  }

  function eagerFallbacks(locale: Locale): Locale[] {
    const eager =
      options.fallbackLoading === "eager" ||
      (options.fallbackLoading === undefined && fallbackLocales?.[locale] !== undefined);
    return eager ? fallbackChain(locale) : [];
  }

  function isLoaded(locale: Locale, namespace: keyof Schemas & string) {
    return (
      cache.fresh(locale, namespace) &&
      eagerFallbacks(locale).every((fb) => cache.fresh(fb, namespace))
    );
  }

  async function load<NS extends keyof Schemas & string = keyof Schemas & string>(
    locale: Locale,
    requested?: readonly NS[],
    { signal }: LoadOptions = {},
    force = false,
  ): Promise<I18nPayload<Locale, Schemas>> {
    const targets =
      requested && requested.length > 1 ? [...new Set(requested)] : (requested ?? namespaceNames);
    const fallbacks = eagerFallbacks(locale);

    async function loadCatalogs(language: Locale): Promise<LoadedNamespaces<Schemas>> {
      const entries = await Promise.all(
        targets.map(
          async (ns) =>
            [ns, await cache.load(language, ns, force && language === locale, signal)] as const,
        ),
      );
      return Object.fromEntries(entries) as LoadedNamespaces<Schemas>;
    }

    const [messages, entries] = await Promise.all([
      loadCatalogs(locale),
      Promise.all(fallbacks.map(async (fb) => [fb, await loadCatalogs(fb)] as const)),
    ]);
    // Include already available fallbacks without starting additional requests.
    if (!fallbacks.length) {
      for (const fb of fallbackChain(locale)) {
        const available = targets.flatMap((ns) => {
          const tree = getCached(fb, ns);
          return tree ? [[ns, tree] as const] : [];
        });
        if (available.length)
          entries.push([fb, Object.fromEntries(available) as LoadedNamespaces<Schemas>]);
      }
    }
    return {
      locale,
      dir: getDir(locale),
      messages,
      ...(entries.length
        ? {
            fallbackMessages: Object.fromEntries(entries) as Partial<
              Record<Locale, LoadedNamespaces<Schemas>>
            >,
          }
        : {}),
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
      if (catalog) cache.prime(locale, ns, catalog);
    }
  }

  async function getTranslator(locale: Locale, namespace: keyof Schemas & string, prefix?: string) {
    const payload = await load(locale, [namespace]);
    return createTranslator(locale, namespace, payload.messages, undefined, {
      prefix,
      snapshot: true,
      fallbackMessages: payload.fallbackMessages,
    });
  }

  function createTranslator(
    locale: Locale,
    namespace: keyof Schemas & string,
    messages: LoadedNamespaces<Schemas>,
    fallbackMessages?: LoadedNamespaces<Schemas>,
    translatorOptions?: CreateTranslatorOptions<string | undefined>,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Translator<any> {
    const primaryTree =
      messages[namespace] ??
      (translatorOptions?.snapshot ? undefined : getCached(locale, namespace));
    const fallbacks: Array<{ locale: Locale; tree: MessageTree }> = [];
    for (const fb of fallbackChain(locale)) {
      const tree =
        (fb === defaultLocale ? fallbackMessages?.[namespace] : undefined) ??
        translatorOptions?.fallbackMessages?.[fb]?.[namespace] ??
        (translatorOptions?.snapshot ? undefined : getCached(fb, namespace));
      if (tree) fallbacks.push({ locale: fb, tree });
    }
    if (locale === defaultLocale && fallbackMessages?.[namespace]) {
      fallbacks.push({ locale, tree: fallbackMessages[namespace]! });
    }

    const layers = translatorOptions?.overrides;
    const prefix = translatorOptions?.prefix;
    const formatOpts: FormatOptions = {
      formats,
      formatsKey,
      timeZone: translatorOptions?.timeZone ?? defaultTimeZone,
    };

    const fullKey = (key: string) => (prefix ? `${prefix}.${key}` : key);

    const resolveLeaf = (key: string) => {
      const resolvedKey = fullKey(key);
      if (layers)
        for (const tree of layers) {
          const value = lookupMessage(tree, resolvedKey);
          if (value !== undefined) return { locale, template: value };
        }
      const primary = lookupMessage(primaryTree, resolvedKey);
      if (primary !== undefined) return { locale, template: primary };
      for (const { locale: source, tree } of fallbacks) {
        const found = lookupMessage(tree, resolvedKey);
        if (found !== undefined) {
          if (listeners.size)
            emit({
              type: "fallbackUsed",
              locale,
              namespace,
              key: resolvedKey,
              sourceLocale: source,
            });
          return { locale: source, template: found };
        }
      }
      return undefined;
    };

    const t = ((key: string, params?: Readonly<Record<string, PrimitiveType>>): string => {
      const leaf = resolveLeaf(key);
      if (leaf === undefined) {
        const resolvedKey = fullKey(key);
        emit({ type: "missingKey", locale, namespace, key: resolvedKey });
        const override = onMissingKey?.({ locale, namespace, key: resolvedKey });
        return typeof override === "string" ? override : resolvedKey;
      }
      try {
        return formatMessage(leaf.locale, leaf.template, params, formatOpts);
      } catch (err) {
        return handleError(err, { locale, namespace, key: fullKey(key), template: leaf.template });
      }
    }) as unknown as Translator<MessageTree>;

    t.has = (key: string) => resolveLeaf(key) !== undefined;
    t.raw = (key: string) => resolveLeaf(key)?.template;
    t.resolve = resolveLeaf;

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
    reload: (locale, namespaces, options) => load(locale, namespaces, options, true),
    invalidate(locale, target = namespaceNames) {
      for (const ns of target) cache.invalidate(locale, ns);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getTranslator: getTranslator as I18nInstance<Locale, Schemas>["getTranslator"],
    async translate(locale, namespace, key, ...args) {
      const t = await getTranslator(locale, namespace);
      return (t as (...values: unknown[]) => string)(key, ...args);
    },
    preload,
    getCached,
    isLoaded,
    prime,
    createTranslator: createTranslator as I18nInstance<Locale, Schemas>["createTranslator"],
    createFormatters: (locale, tz) => createIntlFormatters(locale, tz ?? defaultTimeZone),
    clearCache: cache.clear,
  };
}
