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
  MessageOverrides,
  CatalogOverrides,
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

function readBrowserCookie<Locale extends string>(locales: readonly Locale[], storageKey: string) {
  try {
    return parseLocaleCookie(document.cookie, { locales, storageKey });
  } catch {
    // Some browsers and WebViews restrict access to document.cookie.
    return undefined;
  }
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

  if (storage === "cookie" || storage === "both") {
    const matched = readBrowserCookie(i18n.locales, storageKey);
    if (matched) return matched;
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
  layers?: readonly LoadedNamespaces<Record<string, MessageTree>>[];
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
  if (storage === "localStorage" || storage === "both") {
    try {
      // Write the cookie first. A previous cookie may have expired while the
      // same localStorage value survived, in which case setItem alone is silent.
      const local = window.localStorage;
      if (storage === "both" && local.getItem(storageKey) === locale) local.removeItem(storageKey);
      local.setItem(storageKey, locale);
    } catch {
      // Ignore restricted storage environments.
    }
  }
}

// This store belongs to one provider and one locale. Server and route payloads
// never enter the shared loader cache. Notify only readers of a changed catalog.
interface Snapshot {
  catalog?: MessageTree;
  error?: Error;
  fallbacks?: CreateTranslatorOptions["fallbackMessages"];
  isolated?: boolean;
}
const empty: Snapshot = {};

function createCatalogStore(
  i18n: I18nInstance<any, any>,
  locale: string,
  initial?: LoadedNamespaces<Record<string, MessageTree>>,
  seededFallbacks?: Snapshot["fallbacks"],
) {
  const snapshots = new Map<string, Snapshot>();
  const requests = new Map<string, Promise<void>>();
  const listeners = new Map<string, Set<() => void>>();
  for (const ns of i18n.namespaceNames) {
    const seed = initial?.[ns];
    if (seed) snapshots.set(ns, { catalog: seed, isolated: true, fallbacks: seededFallbacks });
    else if (initial === undefined && i18n.isLoaded(locale, ns))
      snapshots.set(ns, { catalog: i18n.getCached(locale, ns) });
  }
  const read = (ns: string) => snapshots.get(ns) ?? empty;
  function set(ns: string, snapshot: Snapshot) {
    snapshots.set(ns, snapshot);
    listeners.get(ns)?.forEach((notify) => notify());
  }
  function ensure(ns: string, retry = false): Promise<void> {
    const active = requests.get(ns);
    if (active) return active;
    if (!retry && (read(ns).catalog || read(ns).error)) return Promise.resolve();
    const job = i18n
      .load(locale, [ns])
      .then(
        ({ messages, fallbackMessages }) => {
          if (requests.get(ns) === job)
            set(ns, { catalog: messages[ns], fallbacks: fallbackMessages, isolated: true });
        },
        (error: unknown) => {
          if (requests.get(ns) === job)
            set(ns, {
              ...read(ns),
              error: error instanceof Error ? error : new Error(String(error)),
            });
        },
      )
      .finally(() => {
        if (requests.get(ns) === job) requests.delete(ns);
      });
    requests.set(ns, job);
    if (retry) set(ns, { ...read(ns), error: undefined });
    return job;
  }
  let unsubscribe: (() => void) | undefined;
  function connect() {
    return i18n.subscribe((event) => {
      const { namespace: ns } = event;
      if (!listeners.has(ns)) return;
      const previous = read(ns);
      if (event.locale !== locale) {
        if (event.type !== "catalogUpdated" || !event.refresh) return;
        const fb = previous.fallbacks?.[event.locale];
        if (fb?.[ns]) {
          set(ns, {
            ...previous,
            fallbacks: {
              ...previous.fallbacks,
              [event.locale]: { ...fb, [ns]: i18n.getCached(event.locale, ns) },
            },
          });
        } else if (!previous.isolated) set(ns, { ...previous });
        return;
      }
      if (event.type === "invalidated") {
        requests.delete(ns);
        set(ns, empty);
        void ensure(ns);
      } else if (event.type === "catalogUpdated" && event.refresh) {
        const catalog = i18n.getCached(locale, ns);
        if (!catalog) return;
        requests.delete(ns);
        set(ns, { ...previous, catalog, error: undefined });
      }
    });
  }
  return {
    read,
    ensure,
    subscribe(ns: string, listener: () => void) {
      unsubscribe ??= connect();
      const set = listeners.get(ns) ?? new Set();
      listeners.set(ns, set);
      set.add(listener);
      return () => {
        set.delete(listener);
        if (!set.size) listeners.delete(ns);
        if (!listeners.size) {
          unsubscribe?.();
          unsubscribe = undefined;
        }
      };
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
  /** Partial, provider-local replacement strings, scoped to the active language. */
  overrides?: MessageOverrides<Schemas>;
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
  /** Recheck the locale cookie after hydration and on history restores. Defaults to false. */
  reconcileCookie?: boolean;
  /**
   * Called after a local choice commits and persists. External updates do not fire it.
   * Failures in this callback never roll back the committed locale.
   */
  onLocaleChange?: (locale: Locale) => unknown;
  children: ReactNode;
}

export function I18nProvider<Locale extends string, Schemas extends Record<string, MessageTree>>({
  i18n,
  initialLocale,
  initialMessages,
  overrides,
  initialFallbackMessages,
  timeZone,
  storageKey = DEFAULT_LOCALE_STORAGE_KEY,
  storage = "both",
  storageAdapter,
  cookieOptions,
  syncDocument = true,
  syncTabs = true,
  reconcileCookie = false,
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
  const seedFallbacks = fromLoader ? initialFallbackMessages : state.fallbacks;
  const store = useMemo(
    () => createCatalogStore(i18n, state.locale, seed, seedFallbacks),
    [i18n, state.locale, seed, seedFallbacks],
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
      // Ignore session storage and older events queued while the tab was suspended.
      if (event.storageArea) {
        try {
          if (event.storageArea !== window.localStorage) return;
          if (event.storageArea.getItem(storageKey) !== event.newValue) return;
        } catch {
          return;
        }
      }
      void switchLocale(event.newValue, true).catch(() => undefined);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [switchLocale, storage, storageAdapter, storageKey, syncTabs]);

  useEffect(() => {
    if (!reconcileCookie || storageAdapter || typeof window === "undefined") return;
    if (storage !== "cookie" && storage !== "both") return;
    const refresh = () => {
      const locale = readBrowserCookie(i18n.locales, storageKey);
      if (locale) void switchLocale(locale, true).catch(() => undefined);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener("pageshow", onPageShow);
    refresh();
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [i18n, reconcileCookie, storage, storageAdapter, storageKey, switchLocale]);

  const fallbacks = seedFallbacks;
  const stateValue = useMemo<InternalStateValue>(
    () => ({
      locale: state.locale,
      dir: i18n.getDir(state.locale),
      timeZone: effectiveTimeZone,
      store,
      layers: overrides ? [overrides as LoadedNamespaces<Schemas>] : undefined,
      fallbacks,
      setLocale,
      registerNamespace,
    }),
    [
      effectiveTimeZone,
      fallbacks,
      overrides,
      i18n,
      registerNamespace,
      setLocale,
      state.locale,
      store,
    ],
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
  overrides,
  fallbackMessages,
  children,
}: {
  namespace: string;
  /** Locale that `messages` belongs to. Defaults to the provider's locale at mount time. */
  locale?: string;
  messages?: MessageTree;
  overrides?: MessageTree;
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
    if (!local && !overrides) return ctx;
    let fallbacks = ctx.fallbacks;
    if (local && fallbackMessages) {
      const merged = { ...fallbacks };
      for (const [language, catalogs] of Object.entries(fallbackMessages)) {
        const tree = catalogs?.[namespace];
        if (tree) merged[language] = { ...merged[language], [namespace]: tree };
      }
      fallbacks = merged;
    }
    return {
      ...ctx,
      fallbacks,
      overrides: local ? { ...ctx.overrides, [namespace]: local } : ctx.overrides,
      layers:
        overrides && (locale === undefined || matches)
          ? [{ [namespace]: overrides }, ...(ctx.layers ?? [])]
          : ctx.layers,
    };
  }, [ctx, local, namespace, fallbackMessages, overrides, locale, matches]);

  useCatalog(scoped, namespace);
  return createElement(I18nStateContext.Provider, { value: scoped }, children);
}

function useCatalog(ctx: InternalStateValue, ns: string) {
  const { store, registerNamespace, overrides } = ctx;
  const local = overrides?.[ns];
  const subscribe = useCallback(
    (notify: () => void) => (local ? () => {} : store.subscribe(ns, notify)),
    [store, ns, local],
  );
  const getSnapshot = useCallback(() => store.read(ns), [store, ns]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    const unregister = registerNamespace(ns);
    if (!local) void store.ensure(ns);
    return unregister;
  }, [local, ns, registerNamespace, store]);
  return useMemo<Snapshot>(
    () => (local ? { catalog: local, isolated: true } : snapshot),
    [local, snapshot],
  );
}

export interface NamespaceStatus {
  readonly isReady: boolean;
  readonly error?: Error;
  readonly retry: () => Promise<void>;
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
    return useTranslationState(namespace ?? "default", prefix).t;
  }

  function useTranslationState(ns: string, prefix?: string) {
    const ctx = useInternalI18n();
    const snapshot = useCatalog(ctx, ns);
    const { catalog, isolated, error, fallbacks } = snapshot;
    const retry = useCallback(() => ctx.store.ensure(ns, true), [ctx.store, ns]);

    const t = useMemo(() => {
      const base = i18n.createTranslator(
        ctx.locale as Locale,
        ns as keyof Schemas & string,
        { [ns]: catalog } as LoadedNamespaces<Schemas>,
        undefined,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        {
          prefix,
          timeZone: ctx.timeZone,
          fallbackMessages: fallbacks ?? ctx.fallbacks,
          snapshot: isolated || !catalog,
          overrides: ctx.layers?.map((layer) => layer[ns]).filter(Boolean),
        } as any,
      );
      return attachRich(
        base as unknown as Translator<MessageTree>,
        ctx.locale,
        ns,
        prefix,
        { formats: i18n.formats, formatsKey: i18n.formatsKey, timeZone: ctx.timeZone },
        i18n,
      );
    }, [ctx.locale, snapshot, ctx.layers, ctx.fallbacks, ctx.timeZone, ns, prefix]);
    return { t, isReady: Boolean(catalog), error, retry, store: ctx.store };
  }

  function useSuspenseTranslations(namespace?: string, prefix?: string): RichTranslator<any> {
    const ns = namespace ?? "default";
    const { t, isReady, error, store } = useTranslationState(ns, prefix);
    if (error) throw error;
    if (!isReady) throw store.ensure(ns);
    return t;
  }

  function useI18n(): "default" extends keyof Schemas
    ? LocaleControls<Locale> &
        NamespaceStatus & {
          readonly t: RichTranslator<Schemas["default"]>;
        }
    : never;
  function useI18n<NS extends keyof Schemas & string>(
    namespace: NS,
  ): LocaleControls<Locale> &
    NamespaceStatus & {
      readonly t: RichTranslator<Schemas[NS]>;
    };
  function useI18n<NS extends keyof Schemas & string, Prefix extends MessagePrefix<Schemas[NS]>>(
    namespace: NS,
    prefix: Prefix,
  ): LocaleControls<Locale> &
    NamespaceStatus & {
      readonly t: RichTranslator<LookupSubtree<Schemas[NS], Prefix>>;
    };
  function useI18n(
    namespace?: string,
    prefix?: string,
  ): LocaleControls<Locale> &
    NamespaceStatus & {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      readonly t: RichTranslator<any>;
    } {
    const controls = useLocale();
    const { t, isReady, error, retry } = useTranslationState(namespace ?? "default", prefix);
    return useMemo(
      () => ({
        ...controls,
        t,
        isReady,
        error,
        retry,
        isLoading: controls.isLoading || (!isReady && !error),
      }),
      [controls, isReady, t, error, retry],
    );
  }

  function NamespaceProvider<NS extends keyof Schemas & string>({
    namespace,
    locale,
    overrides,
    messages,
    fallbackMessages,
    children,
  }: {
    namespace: NS;
    locale?: Locale;
    messages?: MessageTree;
    overrides?: CatalogOverrides<Schemas[NS]>;
    fallbackMessages?: I18nPayload<Locale, Schemas>["fallbackMessages"];
    children: ReactNode;
  }) {
    return createElement(I18nNamespaceProvider, {
      namespace,
      locale,
      messages,
      overrides: overrides as MessageTree | undefined,
      fallbackMessages,
      children,
    });
  }

  return {
    I18nProvider: I18nProvider<Locale, Schemas>,
    NamespaceProvider,
    useLocale,
    useTranslations,
    useSuspenseTranslations: useSuspenseTranslations as typeof useTranslations,
    useI18n,
  };
}
