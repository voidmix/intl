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
  LocaleMessages,
  LookupSubtree,
  MessagePrefix,
  MessageTree,
  NamespaceLoaders,
  NamespaceSchemas,
  NamespacesConfig,
  Translator,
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

export interface LoadErrorInfo<Locale extends string> {
  readonly locale: Locale;
  readonly namespace: string;
  readonly attempts: number;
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
  /** Hydrate alongside messages when eager fallbacks are enabled. */
  readonly fallbackMessages?: Partial<Record<Locale, LoadedNamespaces<Schemas>>>;
}

export interface CreateTranslatorOptions<Prefix extends string | undefined = undefined> {
  readonly prefix?: Prefix;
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
  /** Load the fallback chain with each namespace. Defaults to eager for configured chains. */
  readonly fallbackLoading?: "cached" | "eager";
  /** Additional attempts per failed lazy loader. Defaults to zero. */
  readonly loadRetries?: number;
  /** Called once after the last failed attempt, including background loads. */
  readonly onLoadError?: (error: Error, info: LoadErrorInfo<Locale>) => void;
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
type LoaderInputs<Locale extends string> = Readonly<Record<Locale, unknown>>;
type NamespaceInputs<Locale extends string> = Readonly<Record<string, LoaderInputs<Locale>>>;

export interface MultiNamespaceI18nOptions<
  Locale extends string,
  DefaultLocale extends Locale,
  Namespaces extends NamespaceInputs<Locale>,
> extends BaseI18nOptions<Locale, DefaultLocale> {
  readonly namespaces: Namespaces & (Namespaces extends NamespacesConfig<Locale> ? unknown : never);
  readonly messages?: never;
}

export interface SingleNamespaceI18nOptions<
  Locale extends string,
  DefaultLocale extends Locale,
  Messages extends LoaderInputs<Locale>,
> extends BaseI18nOptions<Locale, DefaultLocale> {
  readonly messages: Messages & (Messages extends NamespaceLoaders<Locale> ? unknown : never);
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
  const defaultTimeZone = options.timeZone;
  const formats = options.formats;
  const formatsKey = formats ? JSON.stringify(formats) : "";
  const fallbackLocales = options.fallbackLocales;
  const retries = options.loadRetries ?? 0;
  if (!Number.isSafeInteger(retries) || retries < 0) {
    throw new RangeError("@voidmix/intl: loadRetries must be a non-negative integer");
  }
  const onMissingKey = options.onMissingKey;
  const onError = options.onError;
  const localeSet = new Set<string>(locales);
  const rtlSet = createRtlSet(options.rtlLocales);

  const namespaces: NamespacesConfig<Locale> =
    options.namespaces ?? { default: options.messages };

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

  function findLoader(locale: Locale, namespace: string) {
    const loaders = Object.hasOwn(namespaces, namespace) ? namespaces[namespace] : undefined;
    return loaders && Object.hasOwn(loaders, locale) ? loaders[locale] : undefined;
  }

  function getCached<NS extends keyof Schemas & string>(
    locale: Locale,
    namespace: NS,
  ): MessageTree | undefined {
    const key = cacheKey(locale, namespace);
    const existing = cache.get(key);
    if (existing) return existing;
    const loader = findLoader(locale, namespace);
    return typeof loader === "function" ? undefined : loader;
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
      Boolean(getCached(locale, namespace)) &&
      eagerFallbacks(locale).every((fb) => getCached(fb, namespace) !== undefined)
    );
  }

  async function loadSingle(locale: Locale, namespace: string): Promise<MessageTree> {
    const key = cacheKey(locale, namespace);
    const cached = cache.get(key);
    if (cached) return cached;

    const existingPromise = inflight.get(key);
    if (existingPromise) return existingPromise;

    const loader = findLoader(locale, namespace);
    if (!loader) {
      throw new Error(
        `@voidmix/intl: missing loader for namespace "${namespace}" and locale "${locale}"`,
      );
    }

    if (typeof loader !== "function") {
      cache.set(key, loader);
      return loader;
    }

    // Defer invocation so synchronous throws and retries share the same inflight entry.
    const promise: Promise<MessageTree> = Promise.resolve().then(async () => {
      try {
        for (let attempt = 1; ; attempt++) {
          try {
            const catalog = await loader();
            if (inflight.get(key) === promise) cache.set(key, catalog);
            return catalog;
          } catch (cause) {
            if (inflight.get(key) !== promise) throw cause;
            if (attempt <= retries) continue;
            // A reporting hook may itself initiate a fresh load.
            inflight.delete(key);
            const error = cause instanceof Error ? cause : new Error(String(cause));
            try {
              await options.onLoadError?.(error, { locale, namespace, attempts: attempt });
            } catch {
              // Reporting failures must preserve the original loader rejection.
            }
            throw cause;
          }
        }
      } finally {
        if (inflight.get(key) === promise) inflight.delete(key);
      }
    });

    inflight.set(key, promise);
    return promise;
  }

  async function load<NS extends keyof Schemas & string = keyof Schemas & string>(
    locale: Locale,
    requested?: readonly NS[],
  ): Promise<I18nPayload<Locale, Schemas>> {
    const targets: readonly string[] = requested ?? namespaceNames;
    const fallbacks = eagerFallbacks(locale);

    async function loadCatalogs(language: Locale): Promise<LoadedNamespaces<Schemas>> {
      const entries = await Promise.all(
        targets.map(async (ns) => [ns, await loadSingle(language, ns)] as const),
      );
      return Object.fromEntries(entries) as LoadedNamespaces<Schemas>;
    }

    const [messages, entries] = await Promise.all([
      loadCatalogs(locale),
      Promise.all(fallbacks.map(async (fb) => [fb, await loadCatalogs(fb)] as const)),
    ]);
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
      if (catalog) {
        const key = cacheKey(locale, ns);
        inflight.delete(key);
        cache.set(key, catalog);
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
    const fallbacks: Array<{ locale: Locale; tree: MessageTree }> = [];
    for (const fb of fallbackChain(locale)) {
      const tree =
        (fb === defaultLocale ? fallbackMessages?.[namespace] : undefined) ??
        translatorOptions?.fallbackMessages?.[fb]?.[namespace] ??
        getCached(fb, namespace);
      if (tree) fallbacks.push({ locale: fb, tree });
    }
    if (locale === defaultLocale && fallbackMessages?.[namespace]) {
      fallbacks.push({ locale, tree: fallbackMessages[namespace]! });
    }

    const prefix = translatorOptions?.prefix;
    const formatOpts: FormatOptions = {
      formats,
      formatsKey,
      timeZone: translatorOptions?.timeZone ?? defaultTimeZone,
    };

    const fullKey = (key: string) => (prefix ? `${prefix}.${key}` : key);

    const resolveLeaf = (key: string) => {
      const resolvedKey = fullKey(key);
      const primary = lookupMessage(primaryTree, resolvedKey);
      if (primary !== undefined) return { locale, template: primary };
      for (const { locale: source, tree } of fallbacks) {
        const found = lookupMessage(tree, resolvedKey);
        if (found !== undefined) return { locale: source, template: found };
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
        return formatMessage(leaf.locale, leaf.template, params, formatOpts);
      } catch (err) {
        return handleError(err, { locale, namespace, key: resolvedKey, template: leaf.template });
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
    preload,
    getCached,
    isLoaded,
    prime,
    createTranslator: createTranslator as I18nInstance<Locale, Schemas>["createTranslator"],
    createFormatters: (locale, tz) => createIntlFormatters(locale, tz ?? defaultTimeZone),
    clearCache: () => {
      cache.clear();
      inflight.clear();
    },
  };
}
