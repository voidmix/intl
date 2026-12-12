import {
  createContext,
  createElement,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useSyncExternalStore,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { FormatXMLElementFn, PrimitiveType } from "intl-messageformat";
import type { CreateTranslatorOptions, I18nInstance, I18nPayload, IntlFormatters } from "./core";
import { formatRichMessage, type FormatOptions } from "./format";
import { parseMarkup } from "./markup";
import {
  DEFAULT_LOCALE_STORAGE_KEY,
  parseLocaleCookie,
  serializeLocaleCookie,
  type CookieOptions,
} from "./server";
import type {
  Direction,
  LoadedNamespaces,
  LookupMessage,
  LookupSubtree,
  MarkupNode,
  MessageKey,
  MessagePrefix,
  MessageTree,
  RichRenderer,
  RichRenderers,
  Translator,
  TranslatorArgs,
} from "./types";

export type LocaleStorageMode = "cookie" | "localStorage" | "both" | "none";

export interface LocaleStorageAdapter {
  read?(): string | null | undefined;
  write(locale: string): void | Promise<void>;
}

export interface AsyncLocaleStorageAdapter {
  read?(): Promise<string | null | undefined>;
  write(locale: string): void | Promise<void>;
}

export interface RichTranslator<Catalog extends MessageTree> extends Translator<Catalog> {
  rich<K extends MessageKey<Catalog>>(
    key: K,
    renderers: RichRenderers<LookupMessage<Catalog, K>, ReactNode>,
    ...args: TranslatorArgs<LookupMessage<Catalog, K>>
  ): ReactNode;
}

function renderMarkupNodes(
  nodes: readonly MarkupNode[],
  renderers: Readonly<Record<string, RichRenderer<ReactNode>>>,
): ReactNode {
  return nodes.map((node, index) => {
    if (node.type === "text") return node.value;
    const children = renderMarkupNodes(node.children, renderers);
    const renderer = Object.hasOwn(renderers, node.name) ? renderers[node.name] : undefined;
    return createElement(Fragment, { key: index }, renderer ? renderer(children) : children);
  });
}

/**
 * Renders `<tag>...</tag>` / `<tag />` markup in a string using React component renderers.
 * Useful directly for backend-provided strings or custom rich-text messages.
 */
export function renderMarkup(
  text: string,
  renderers: Readonly<Record<string, RichRenderer<ReactNode>>>,
): ReactNode {
  return renderMarkupNodes(parseMarkup(text), renderers);
}

function wrapChunks(chunks: Array<string | ReactNode>): ReactNode {
  if (chunks.length === 0) return null;
  if (chunks.length === 1) return chunks[0];
  return chunks.map((chunk, index) => createElement(Fragment, { key: index }, chunk));
}

function attachRich<Catalog extends MessageTree>(
  base: Translator<Catalog>,
  locale: string,
  namespace: string,
  prefix: string | undefined,
  formatOpts: FormatOptions,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  i18n: I18nInstance<any, any>,
): RichTranslator<Catalog> {
  const rich = base as RichTranslator<Catalog>;
  rich.rich = ((
    key: MessageKey<Catalog>,
    renderers: Readonly<Record<string, RichRenderer<ReactNode>>>,
    ...args: TranslatorArgs<LookupMessage<Catalog, typeof key>>
  ): ReactNode => {
    const resolved = base.resolve(key);
    if (!resolved) {
      return base(key, ...args);
    }
    const { template } = resolved;
    const params = args[0] as Readonly<Record<string, PrimitiveType>> | undefined;
    const values: Record<string, PrimitiveType | ReactNode | FormatXMLElementFn<ReactNode>> = {
      ...(params ?? {}),
    };
    for (const [tag, renderer] of Object.entries(renderers)) {
      values[tag] = (chunks) => renderer(wrapChunks(chunks));
    }
    try {
      const formatted = formatRichMessage<ReactNode>(resolved.locale, template, values, formatOpts);
      return Array.isArray(formatted) ? wrapChunks(formatted) : formatted;
    } catch (err) {
      const resolvedKey = prefix ? `${prefix}.${key}` : key;
      return i18n.handleError(err, { locale, namespace, key: resolvedKey, template });
    }
  }) as RichTranslator<Catalog>["rich"];
  return rich;
}

/**
 * Detects the best initial locale on the client (SPA / Tauri Desktop / Browser).
 * Priority: localStorage -> document.cookie -> navigator.languages -> navigator.language -> defaultLocale.
 * Safe in SSR (returns `defaultLocale`) and restricted WebViews.
 */
export function detectClientLocale<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
>(
  i18n: I18nInstance<Locale, Schemas>,
  options: {
    storageKey?: string;
    storage?: LocaleStorageMode;
    storageAdapter?: LocaleStorageAdapter;
  } = {},
): Locale {
  if (options.storageAdapter?.read) {
    try {
      const matched = i18n.matchLocale(options.storageAdapter.read());
      if (matched) return matched;
    } catch {
      // Ignore failing custom storage adapters.
    }
  }

  if (typeof window === "undefined") return i18n.defaultLocale;
  const storageKey = options.storageKey ?? DEFAULT_LOCALE_STORAGE_KEY;
  const storage = options.storage ?? "both";

  if (storage === "localStorage" || storage === "both") {
    try {
      const saved = window.localStorage.getItem(storageKey);
      const matched = i18n.matchLocale(saved);
      if (matched) return matched;
    } catch {
      // Ignore restricted storage environments.
    }
  }

  if ((storage === "cookie" || storage === "both") && typeof document !== "undefined") {
    try {
      const matched = parseLocaleCookie(document.cookie, {
        locales: i18n.locales,
        storageKey,
      });
      if (matched) return matched;
    } catch {
      // Ignore restricted cookie environments.
    }
  }

  if (typeof navigator !== "undefined") {
    const candidates =
      Array.isArray(navigator.languages) && navigator.languages.length > 0
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : [];
    for (const tag of candidates) {
      const matched = i18n.matchLocale(tag);
      if (matched) return matched;
    }
  }

  return i18n.defaultLocale;
}

export async function detectClientLocaleAsync<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
>(
  i18n: I18nInstance<Locale, Schemas>,
  options: {
    storageKey?: string;
    storage?: LocaleStorageMode;
    storageAdapter?: AsyncLocaleStorageAdapter | LocaleStorageAdapter;
  } = {},
): Promise<Locale> {
  const { storageAdapter, ...browser } = options;
  if (storageAdapter?.read) {
    try {
      const matched = i18n.matchLocale(await storageAdapter.read());
      if (matched) return matched;
    } catch {
      // Continue with browser preferences or the default locale.
    }
  }
  return detectClientLocale(i18n, browser);
}

const useCommitEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

interface InternalStateValue {
  locale: string;
  dir: Direction;
  timeZone?: string;
  store: ReturnType<typeof createCatalogStore>;
  fallbacks?: CreateTranslatorOptions["fallbackMessages"];
  overrides?: Record<string, MessageTree>;
  setLocale: (locale: string) => Promise<void>;
  registerNamespace: (namespace: string) => () => void;
}

const I18nStateContext = createContext<InternalStateValue | null>(null);
const I18nLoadingContext = createContext<boolean>(false);

async function persistLocale(
  locale: string,
  storage: LocaleStorageMode,
  storageKey: string,
  cookieOptions?: Omit<CookieOptions, "storageKey">,
  storageAdapter?: LocaleStorageAdapter | AsyncLocaleStorageAdapter,
) {
  if (storageAdapter) {
    try {
      await storageAdapter.write(locale);
    } catch {
      // Persistence failures must not prevent or roll back a locale transition.
    }
    return;
  }
  if (typeof window === "undefined" || storage === "none") return;
  if (storage === "localStorage" || storage === "both") {
    try {
      window.localStorage.setItem(storageKey, locale);
    } catch {
      // Ignore restricted storage environments.
    }
  }
  if ((storage === "cookie" || storage === "both") && typeof document !== "undefined") {
    try {
      const secure = cookieOptions?.secure ?? window.location.protocol === "https:";
      document.cookie = serializeLocaleCookie(locale, {
        ...cookieOptions,
        storageKey,
        secure,
      });
    } catch {
      // Ignore restricted cookie environments.
    }
  }
}

// This store belongs to one provider and one locale. Server and route payloads
// never enter the shared loader cache. Notify only readers of a changed catalog.
function createCatalogStore(
  i18n: I18nInstance<any, any>,
  locale: string,
  initial: LoadedNamespaces<Record<string, MessageTree>>,
) {
  const catalogs = new Map(Object.entries(initial));
  const listeners = new Map<string, Set<() => void>>();
  for (const ns of i18n.namespaceNames) {
    if (!catalogs.get(ns) && i18n.isLoaded(locale, ns))
      catalogs.set(ns, i18n.getCached(locale, ns));
  }
  const read = (ns: string) => catalogs.get(ns);
  return {
    read,
    subscribe(ns: string, listener: () => void) {
      const set = listeners.get(ns) ?? new Set();
      listeners.set(ns, set);
      set.add(listener);
      return () => {
        set.delete(listener);
        if (!set.size) listeners.delete(ns);
      };
    },
    async ensure(ns: string) {
      if (read(ns)) return;
      const { messages } = await i18n.load(locale, [ns]);
      const catalog = messages[ns];
      if (!catalog || catalogs.get(ns) === catalog) return;
      catalogs.set(ns, catalog);
      listeners.get(ns)?.forEach((notify) => notify());
    },
  };
}

export interface I18nProviderProps<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
> {
  i18n: I18nInstance<Locale, Schemas>;
  /** Initial locale resolved on server (SSR) or client. Defaults to `i18n.defaultLocale`. */
  initialLocale?: Locale;
  /**
   * Initial messages resolved in the root/route loader for zero-flash SSR hydration.
   * Pass initialFallbackMessages alongside eager fallback payloads.
   */
  initialMessages?: LoadedNamespaces<Schemas>;
  initialFallbackMessages?: I18nPayload<Locale, Schemas>["fallbackMessages"];
  /**
   * Optional per-provider IANA time zone (overrides `i18n.timeZone`) for SSR-consistent
   * date & time formatting.
   */
  timeZone?: string;
  /** Storage key for cookie / localStorage persistence. Defaults to `"locale"`. */
  storageKey?: string;
  /** Where to persist client locale changes. Defaults to `"both"`. */
  storage?: LocaleStorageMode;
  /** Optional custom storage adapter (e.g. React Native SecureStore/AsyncStorage). Overrides `storage`. */
  storageAdapter?: LocaleStorageAdapter | AsyncLocaleStorageAdapter;
  cookieOptions?: Omit<CookieOptions, "storageKey">;
  /** Sync `document.documentElement.lang` and `.dir` on client. Defaults to `true`. */
  syncDocument?: boolean;
  /** Listen to cross-tab `localStorage` changes. Defaults to `true`. */
  syncTabs?: boolean;
  /**
   * Optional callback fired after the active locale commits and persists.
   * Failures in this callback never roll back the committed locale.
   */
  onLocaleChange?: (locale: Locale) => unknown;
  children: ReactNode;
}

export function I18nProvider<Locale extends string, Schemas extends Record<string, MessageTree>>({
  i18n,
  initialLocale,
  initialMessages,
  initialFallbackMessages,
  timeZone,
  storageKey = DEFAULT_LOCALE_STORAGE_KEY,
  storage = "both",
  storageAdapter,
  cookieOptions,
  syncDocument = true,
  syncTabs = true,
  onLocaleChange,
  children,
}: I18nProviderProps<Locale, Schemas>) {
  const startLocale = initialLocale ?? i18n.defaultLocale;
  const effectiveTimeZone = timeZone ?? i18n.timeZone;
  const [state, setState] = useState<{
    locale: Locale;
    messages?: LoadedNamespaces<Schemas>;
    fallbacks?: I18nPayload<Locale, Schemas>["fallbackMessages"];
  }>(() => ({
    locale: startLocale,
    messages: initialMessages,
    fallbacks: initialFallbackMessages,
  }));
  const [previous, setPrevious] = useState(initialLocale);
  // React retries this render before rendering children. No global cache writes.
  if (previous !== initialLocale) {
    setPrevious(initialLocale);
    if (initialLocale !== undefined && initialMessages) {
      setState({
        locale: initialLocale,
        messages: initialMessages,
        fallbacks: initialFallbackMessages,
      });
    }
  }

  const fromLoader = state.locale === startLocale && initialMessages !== undefined;
  const seed = fromLoader ? initialMessages : state.messages;
  const store = useMemo(
    () => createCatalogStore(i18n, state.locale, seed ?? {}),
    [i18n, state.locale, seed],
  );
  const [isLoading, setIsLoading] = useState(false);
  const active = useRef(new Map<string, number>());
  const registerNamespace = useCallback((ns: string) => {
    const counts = active.current;
    counts.set(ns, (counts.get(ns) ?? 0) + 1);
    return () => {
      const left = (counts.get(ns) ?? 1) - 1;
      if (left > 0) counts.set(ns, left);
      else counts.delete(ns);
    };
  }, []);

  const sequence = useRef(0);
  const currentLocale = useRef(state.locale);
  const lastInitial = useRef(initialLocale);
  const persistence = useRef(Promise.resolve());
  const options = useRef({ storage, storageKey, cookieOptions, storageAdapter, onLocaleChange });
  const rootNamespaces = useRef(Object.keys(initialMessages ?? {}));

  useCommitEffect(() => {
    currentLocale.current = state.locale;
    options.current = { storage, storageKey, cookieOptions, storageAdapter, onLocaleChange };
    if (fromLoader) rootNamespaces.current = Object.keys(initialMessages ?? {});
  });
  useCommitEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );

  const switchLocale = useCallback(
    async (next: string, external = false) => {
      if (!i18n.isLocale(next)) return;
      // Even choosing the current locale supersedes any pending request.
      const seq = ++sequence.current;
      if (next === currentLocale.current) {
        setIsLoading(false);
        return;
      }
      const targets = new Set([...rootNamespaces.current, ...active.current.keys()]);
      if (!targets.size && i18n.namespaceNames.length) targets.add(i18n.namespaceNames[0]!);
      setIsLoading(true);
      try {
        const payload = await i18n.load(next, [...targets]);
        if (seq !== sequence.current) return;
        currentLocale.current = next;
        setState({ locale: next, messages: payload.messages, fallbacks: payload.fallbackMessages });
      } finally {
        if (seq === sequence.current) setIsLoading(false);
      }

      if (external) return;
      const opts = options.current;
      // Serialize writes so a slow async adapter cannot restore an older choice.
      persistence.current = persistence.current.then(() =>
        persistLocale(next, opts.storage, opts.storageKey, opts.cookieOptions, opts.storageAdapter),
      );
      await persistence.current;
      if (seq === sequence.current) {
        try {
          await opts.onLocaleChange?.(next);
        } catch {
          // Callback failures never roll back a committed locale.
        }
      }
    },
    [i18n],
  );
  const setLocale = useCallback((next: string) => switchLocale(next), [switchLocale]);

  useCommitEffect(() => {
    if (initialLocale === lastInitial.current) return;
    lastInitial.current = initialLocale;
    if (initialLocale !== undefined) {
      // A preloaded URL already rendered synchronously and must also cancel old work.
      void switchLocale(initialLocale, true).catch(() => undefined);
    }
  }, [initialLocale, switchLocale]);

  useEffect(() => {
    if (!syncDocument || typeof document === "undefined") return;
    const root = document.documentElement;
    root.lang = state.locale;
    root.dir = i18n.getDir(state.locale);
  }, [i18n, state.locale, syncDocument]);

  useEffect(() => {
    if (!syncTabs || storageAdapter || typeof window === "undefined") return;
    if (storage !== "localStorage" && storage !== "both") return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey || !event.newValue) return;
      void setLocale(event.newValue).catch(() => undefined);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [setLocale, storage, storageAdapter, storageKey, syncTabs]);

  const fallbacks = fromLoader ? initialFallbackMessages : state.fallbacks;
  const stateValue = useMemo<InternalStateValue>(
    () => ({
      locale: state.locale,
      dir: i18n.getDir(state.locale),
      timeZone: effectiveTimeZone,
      store,
      fallbacks,
      setLocale,
      registerNamespace,
    }),
    [effectiveTimeZone, fallbacks, i18n, registerNamespace, setLocale, state.locale, store],
  );

  return createElement(
    I18nStateContext.Provider,
    { value: stateValue },
    createElement(I18nLoadingContext.Provider, { value: isLoading }, children),
  );
}

/**
 * Mounts an additional route-level namespace (e.g. from a TanStack Router route `loader`)
 * so child components can call `useTranslations("settings")` with zero flash and automatic
 * reloading when the user switches locales on that route.
 */
export function I18nNamespaceProvider({
  namespace,
  locale,
  messages,
  fallbackMessages,
  children,
}: {
  namespace: string;
  /** Locale that `messages` belongs to. Defaults to the provider's locale at mount time. */
  locale?: string;
  messages?: MessageTree;
  fallbackMessages?: CreateTranslatorOptions["fallbackMessages"];
  children: ReactNode;
}) {
  const ctx = useContext(I18nStateContext);
  if (!ctx) {
    throw new Error("@voidmix/intl: I18nNamespaceProvider must be used inside I18nProvider");
  }

  const mountedLocale = useRef(ctx.locale);
  const matches = (locale ?? mountedLocale.current) === ctx.locale;
  const local = matches ? messages : undefined;
  const scoped = useMemo<InternalStateValue>(() => {
    if (!local) return ctx;
    let fallbacks = ctx.fallbacks;
    if (fallbackMessages) {
      const merged = { ...fallbacks };
      for (const [language, catalogs] of Object.entries(fallbackMessages)) {
        const tree = catalogs?.[namespace];
        if (tree) merged[language] = { ...merged[language], [namespace]: tree };
      }
      fallbacks = merged;
    }
    return { ...ctx, fallbacks, overrides: { ...ctx.overrides, [namespace]: local } };
  }, [ctx, local, namespace, fallbackMessages]);

  useCatalog(scoped, namespace);
  return createElement(I18nStateContext.Provider, { value: scoped }, children);
}

function useCatalog(ctx: InternalStateValue, ns: string) {
  const { store, registerNamespace, overrides } = ctx;
  const local = overrides?.[ns];
  const subscribe = useCallback((notify: () => void) => store.subscribe(ns, notify), [store, ns]);
  const getSnapshot = useCallback(() => local ?? store.read(ns), [local, store, ns]);
  const catalog = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    const unregister = registerNamespace(ns);
    if (!local) void store.ensure(ns).catch(() => undefined);
    return unregister;
  }, [local, ns, registerNamespace, store]);
  return catalog;
}

function useInternalI18n(): InternalStateValue {
  const ctx = useContext(I18nStateContext);
  if (!ctx) {
    throw new Error("@voidmix/intl: useLocale/useTranslations must be used inside I18nProvider");
  }
  return ctx;
}

export interface LocaleControls<Locale extends string> {
  readonly locale: Locale;
  readonly dir: Direction;
  readonly timeZone?: string;
  readonly locales: readonly Locale[];
  readonly isLoading: boolean;
  readonly setLocale: (locale: Locale) => Promise<void>;
  readonly format: IntlFormatters;
}

export function createReactI18n<Locale extends string, Schemas extends Record<string, MessageTree>>(
  i18n: I18nInstance<Locale, Schemas>,
) {
  function useLocale(): LocaleControls<Locale> {
    const ctx = useInternalI18n();
    const isLoading = useContext(I18nLoadingContext);
    const format = useMemo(
      () => i18n.createFormatters(ctx.locale as Locale, ctx.timeZone),
      [ctx.locale, ctx.timeZone],
    );
    return useMemo(
      () => ({
        locale: ctx.locale as Locale,
        dir: ctx.dir,
        timeZone: ctx.timeZone,
        locales: i18n.locales,
        isLoading,
        setLocale: ctx.setLocale as (locale: Locale) => Promise<void>,
        format,
      }),
      [ctx.dir, ctx.locale, ctx.setLocale, ctx.timeZone, format, isLoading],
    );
  }

  function useTranslations(): "default" extends keyof Schemas
    ? RichTranslator<Schemas["default"]>
    : never;
  function useTranslations<NS extends keyof Schemas & string>(
    namespace: NS,
  ): RichTranslator<Schemas[NS]>;
  function useTranslations<
    NS extends keyof Schemas & string,
    Prefix extends MessagePrefix<Schemas[NS]>,
  >(namespace: NS, prefix: Prefix): RichTranslator<LookupSubtree<Schemas[NS], Prefix>>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function useTranslations(namespace?: string, prefix?: string): RichTranslator<any> {
    const ctx = useInternalI18n();
    const ns = namespace ?? "default";

    const catalog = useCatalog(ctx, ns);

    return useMemo(() => {
      const base = i18n.createTranslator(
        ctx.locale as Locale,
        ns as keyof Schemas & string,
        { [ns]: catalog } as LoadedNamespaces<Schemas>,
        undefined,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        { prefix, timeZone: ctx.timeZone, fallbackMessages: ctx.fallbacks } as any,
      );
      return attachRich(
        base as unknown as Translator<MessageTree>,
        ctx.locale,
        ns,
        prefix,
        { formats: i18n.formats, formatsKey: i18n.formatsKey, timeZone: ctx.timeZone },
        i18n,
      );
    }, [ctx.locale, catalog, ctx.fallbacks, ctx.timeZone, ns, prefix]);
  }

  function useI18n(): "default" extends keyof Schemas
    ? LocaleControls<Locale> & {
        readonly t: RichTranslator<Schemas["default"]>;
        readonly isReady: boolean;
      }
    : never;
  function useI18n<NS extends keyof Schemas & string>(
    namespace: NS,
  ): LocaleControls<Locale> & {
    readonly t: RichTranslator<Schemas[NS]>;
    readonly isReady: boolean;
  };
  function useI18n<NS extends keyof Schemas & string, Prefix extends MessagePrefix<Schemas[NS]>>(
    namespace: NS,
    prefix: Prefix,
  ): LocaleControls<Locale> & {
    readonly t: RichTranslator<LookupSubtree<Schemas[NS], Prefix>>;
    readonly isReady: boolean;
  };
  function useI18n(
    namespace?: string,
    prefix?: string,
  ): LocaleControls<Locale> & {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    readonly t: RichTranslator<any>;
    readonly isReady: boolean;
  } {
    const ctx = useInternalI18n();
    const controls = useLocale();
    const ns = namespace ?? "default";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const t = useTranslations(ns as any, prefix as any);
    const isReady = Boolean(ctx.overrides?.[ns] ?? ctx.store.read(ns));
    return useMemo(() => ({ ...controls, t, isReady }), [controls, isReady, t]);
  }

  function NamespaceProvider<NS extends keyof Schemas & string>({
    namespace,
    locale,
    messages,
    fallbackMessages,
    children,
  }: {
    namespace: NS;
    locale?: Locale;
    messages?: MessageTree;
    fallbackMessages?: I18nPayload<Locale, Schemas>["fallbackMessages"];
    children: ReactNode;
  }) {
    return createElement(I18nNamespaceProvider, {
      namespace,
      locale,
      messages,
      fallbackMessages,
      children,
    });
  }

  return {
    I18nProvider: I18nProvider<Locale, Schemas>,
    NamespaceProvider,
    useLocale,
    useTranslations,
    useI18n,
  };
}
