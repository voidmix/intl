import {
  createContext,
  createElement,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { FormatXMLElementFn, PrimitiveType } from "intl-messageformat";
import type { I18nInstance, IntlFormatters } from "./core";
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
  MessageParamValue,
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
  write(locale: string): void;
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
    const template = base.raw(key);
    if (template === undefined) {
      return base(key, ...args);
    }
    const params = args[0] as Readonly<Record<string, PrimitiveType>> | undefined;
    const values: Record<string, PrimitiveType | ReactNode | FormatXMLElementFn<ReactNode>> = {
      ...(params ?? {}),
    };
    for (const [tag, renderer] of Object.entries(renderers)) {
      values[tag] = (chunks) => renderer(wrapChunks(chunks));
    }
    try {
      const formatted = formatRichMessage<ReactNode>(locale, template, values, formatOpts);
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

interface InternalStateValue {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  i18n: I18nInstance<any, any>;
  locale: string;
  dir: Direction;
  timeZone?: string;
  locales: readonly string[];
  messages: Record<string, MessageTree>;
  setLocale: (locale: string) => Promise<void>;
  registerNamespace: (namespace: string, initialCatalog?: MessageTree) => () => void;
  ensureNamespace: (namespace: string) => Promise<void>;
}

const I18nStateContext = createContext<InternalStateValue | null>(null);
const I18nLoadingContext = createContext<boolean>(false);

function persistLocale(
  locale: string,
  storage: LocaleStorageMode,
  storageKey: string,
  cookieOptions?: Omit<CookieOptions, "storageKey">,
  storageAdapter?: LocaleStorageAdapter,
) {
  if (storageAdapter) {
    try {
      storageAdapter.write(locale);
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
      const secure =
        cookieOptions?.secure ??
        (typeof window !== "undefined" && window.location.protocol === "https:");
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

function collectInitialMessages<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
>(
  i18n: I18nInstance<Locale, Schemas>,
  locale: Locale,
  initialMessages?: LoadedNamespaces<Schemas>,
): Record<string, MessageTree> {
  const seeded: Record<string, MessageTree> = {};
  if (initialMessages) {
    for (const [ns, cat] of Object.entries(initialMessages)) {
      if (cat) seeded[ns] = cat;
    }
  }
  for (const ns of i18n.namespaceNames) {
    if (!seeded[ns]) {
      const cached = i18n.getCached(locale, ns);
      if (cached) seeded[ns] = cached;
    }
  }
  return seeded;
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
   * Only the active locale's loaded namespaces are needed.
   */
  initialMessages?: LoadedNamespaces<Schemas>;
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
  storageAdapter?: LocaleStorageAdapter;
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

export function I18nProvider<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
>({
  i18n,
  initialLocale,
  initialMessages,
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
    messages: Record<string, MessageTree>;
  }>(() => {
    if (initialMessages) {
      i18n.prime(startLocale, initialMessages);
    }
    return {
      locale: startLocale,
      messages: collectInitialMessages(i18n, startLocale, initialMessages),
    };
  });

  // Zero-flash synchronous derived-state sync when URL/loader `initialLocale` changes
  // with preloaded `initialMessages` (e.g. navigating `/en/about` -> `/ja/about`).
  const [prevInitialLocale, setPrevInitialLocale] = useState(initialLocale);
  if (initialLocale !== undefined && initialLocale !== prevInitialLocale) {
    setPrevInitialLocale(initialLocale);
    if (initialMessages) {
      i18n.prime(initialLocale, initialMessages);
      setState({
        locale: initialLocale,
        messages: collectInitialMessages(i18n, initialLocale, initialMessages),
      });
    }
  }

  const [isLoading, setIsLoading] = useState(false);

  // Track which namespaces are currently active/mounted so `setLocale` reloads them automatically.
  const activeNamespacesRef = useRef<Map<string, number>>(new Map());
  if (activeNamespacesRef.current.size === 0) {
    const initialActive = Object.keys(state.messages);
    for (const ns of initialActive) {
      activeNamespacesRef.current.set(ns, 1);
    }
    if (initialActive.length === 0 && i18n.namespaceNames.length === 1) {
      activeNamespacesRef.current.set(i18n.namespaceNames[0]!, 1);
    }
  }

  // Monotonic token to prevent stale async locale switches from winning races.
  const switchSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const currentLocaleRef = useRef(state.locale);
  currentLocaleRef.current = state.locale;

  const onLocaleChangeRef = useRef(onLocaleChange);
  onLocaleChangeRef.current = onLocaleChange;

  const cookieOptionsRef = useRef(cookieOptions);
  cookieOptionsRef.current = cookieOptions;

  const storageAdapterRef = useRef(storageAdapter);
  storageAdapterRef.current = storageAdapter;

  // React 19 StrictMode replays effects in dev; re-arm on mount and cancel in-flight commits on unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      switchSeqRef.current += 1;
    };
  }, []);

  const prevEffectInitialLocaleRef = useRef(initialLocale);

  // When URL/loader `initialLocale` changes externally, load any active namespaces not yet supplied.
  useEffect(() => {
    if (initialLocale === undefined || initialLocale === prevEffectInitialLocaleRef.current) return;
    prevEffectInitialLocaleRef.current = initialLocale;

    if (initialLocale !== currentLocaleRef.current) {
      // `initialLocale` changed without preloaded `initialMessages` -> load all active namespaces.
      const seq = ++switchSeqRef.current;
      const targets = Array.from(activeNamespacesRef.current.keys()) as (keyof Schemas & string)[];
      const toLoad =
        targets.length > 0
          ? targets
          : (i18n.namespaceNames.slice(0, 1) as (keyof Schemas & string)[]);
      setIsLoading(true);
      void i18n
        .load(initialLocale, toLoad)
        .then((payload) => {
          if (switchSeqRef.current !== seq) return;
          setState({
            locale: initialLocale,
            messages: payload.messages as Record<string, MessageTree>,
          });
        })
        .finally(() => {
          if (switchSeqRef.current === seq) setIsLoading(false);
        });
      return;
    }

    // `initialLocale` already synced synchronously during render; top up any remaining active namespaces.
    const missingActive = Array.from(activeNamespacesRef.current.keys()).filter(
      (ns) => !i18n.getCached(initialLocale, ns as keyof Schemas & string),
    );
    if (missingActive.length > 0) {
      const seq = ++switchSeqRef.current;
      void i18n
        .load(initialLocale, missingActive as (keyof Schemas & string)[])
        .then((payload) => {
          if (switchSeqRef.current !== seq || currentLocaleRef.current !== initialLocale) return;
          setState((prev) => ({
            ...prev,
            messages: { ...prev.messages, ...(payload.messages as Record<string, MessageTree>) },
          }));
        });
    }
  }, [i18n, initialLocale]);

  // Sync <html lang dir> on client whenever active locale changes.
  useEffect(() => {
    if (!syncDocument || typeof document === "undefined") return;
    const root = document.documentElement;
    root.lang = state.locale;
    root.dir = i18n.getDir(state.locale);
  }, [i18n, state.locale, syncDocument]);

  const setLocale = useCallback(
    async (next: string) => {
      if (!i18n.isLocale(next)) return;
      if (next === currentLocaleRef.current) return;

      const seq = ++switchSeqRef.current;
      const namespacesToLoad = Array.from(activeNamespacesRef.current.keys()) as (keyof Schemas &
        string)[];
      const targets =
        namespacesToLoad.length > 0
          ? namespacesToLoad
          : (i18n.namespaceNames.slice(0, 1) as (keyof Schemas & string)[]);

      setIsLoading(true);
      let committed = false;
      try {
        const payload = await i18n.load(next, targets);
        if (!mountedRef.current || switchSeqRef.current !== seq) return;
        persistLocale(next, storage, storageKey, cookieOptionsRef.current, storageAdapterRef.current);
        setState({
          locale: next,
          messages: payload.messages as Record<string, MessageTree>,
        });
        committed = true;
      } finally {
        if (mountedRef.current && switchSeqRef.current === seq) {
          setIsLoading(false);
        }
      }

      if (committed && mountedRef.current) {
        try {
          await onLocaleChangeRef.current?.(next);
        } catch {
          // Callback failures never roll back a committed locale change.
        }
      }
    },
    [i18n, storage, storageKey],
  );

  // Cross-tab sync when localStorage is enabled.
  useEffect(() => {
    if (!syncTabs || typeof window === "undefined") return;
    if (storage !== "localStorage" && storage !== "both") return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey || !event.newValue) return;
      if (i18n.isLocale(event.newValue) && event.newValue !== currentLocaleRef.current) {
        void setLocale(event.newValue);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [i18n, setLocale, storage, storageKey, syncTabs]);

  const ensureNamespace = useCallback(
    async (namespace: string) => {
      const targetLocale = currentLocaleRef.current;
      const cached = i18n.getCached(targetLocale, namespace as keyof Schemas & string);
      if (cached) {
        setState((prev) =>
          prev.locale === targetLocale && prev.messages[namespace] === cached
            ? prev
            : prev.locale === targetLocale
              ? { ...prev, messages: { ...prev.messages, [namespace]: cached } }
              : prev,
        );
        return;
      }

      const payload = await i18n.load(targetLocale, [namespace as keyof Schemas & string]);
      const loadedCatalog = payload.messages[namespace as keyof Schemas & string];
      if (!loadedCatalog) return;
      setState((prev) =>
        prev.locale === targetLocale
          ? { ...prev, messages: { ...prev.messages, [namespace]: loadedCatalog } }
          : prev,
      );
    },
    [i18n],
  );

  const registerNamespace = useCallback(
    (namespace: string, initialCatalog?: MessageTree) => {
      const count = activeNamespacesRef.current.get(namespace) ?? 0;
      activeNamespacesRef.current.set(namespace, count + 1);

      if (initialCatalog) {
        const locale = currentLocaleRef.current;
        i18n.prime(locale, { [namespace]: initialCatalog } as LoadedNamespaces<Schemas>);
        setState((prev) =>
          prev.messages[namespace] === initialCatalog
            ? prev
            : { ...prev, messages: { ...prev.messages, [namespace]: initialCatalog } },
        );
      } else {
        void ensureNamespace(namespace);
      }

      return () => {
        const current = activeNamespacesRef.current.get(namespace) ?? 0;
        if (current <= 1) {
          activeNamespacesRef.current.delete(namespace);
        } else {
          activeNamespacesRef.current.set(namespace, current - 1);
        }
      };
    },
    [ensureNamespace, i18n],
  );

  const stateValue = useMemo<InternalStateValue>(
    () => ({
      i18n,
      locale: state.locale,
      dir: i18n.getDir(state.locale),
      timeZone: effectiveTimeZone,
      locales: i18n.locales,
      messages: state.messages,
      setLocale,
      registerNamespace,
      ensureNamespace,
    }),
    [
      effectiveTimeZone,
      ensureNamespace,
      i18n,
      registerNamespace,
      setLocale,
      state.locale,
      state.messages,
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
  children,
}: {
  namespace: string;
  /** Locale that `messages` belongs to. Defaults to the provider's locale at mount time. */
  locale?: string;
  messages?: MessageTree;
  children: ReactNode;
}) {
  const ctx = useContext(I18nStateContext);
  if (!ctx) {
    throw new Error("@voidmix/intl: I18nNamespaceProvider must be used inside I18nProvider");
  }

  const mountedLocaleRef = useRef(locale ?? ctx.locale);
  const effectiveLocale = locale ?? mountedLocaleRef.current;
  const matchesActiveLocale = effectiveLocale === ctx.locale;

  // Synchronously prime during render so SSR and first client paint already have the namespace.
  if (messages && matchesActiveLocale && ctx.i18n.getCached(ctx.locale, namespace) !== messages) {
    ctx.i18n.prime(ctx.locale, { [namespace]: messages });
  }

  useEffect(() => {
    return ctx.registerNamespace(namespace, matchesActiveLocale ? messages : undefined);
  }, [ctx.registerNamespace, namespace, messages, matchesActiveLocale]);

  return createElement(Fragment, null, children);
}

function useInternalI18n(): InternalStateValue {
  const ctx = useContext(I18nStateContext);
  if (!ctx) {
    throw new Error(
      "@voidmix/intl: useLocale/useTranslations must be used inside I18nProvider",
    );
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

export function createReactI18n<
  Locale extends string,
  Schemas extends Record<string, MessageTree>,
>(i18n: I18nInstance<Locale, Schemas>) {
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

    useEffect(() => {
      return ctx.registerNamespace(ns);
    }, [ctx.registerNamespace, ns]);

    return useMemo(() => {
      const base = i18n.createTranslator(
        ctx.locale as Locale,
        ns as keyof Schemas & string,
        ctx.messages as LoadedNamespaces<Schemas>,
        undefined,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        { prefix, timeZone: ctx.timeZone } as any,
      );
      return attachRich(
        base as unknown as Translator<MessageTree>,
        ctx.locale,
        ns,
        prefix,
        { formats: i18n.formats, formatsKey: i18n.formatsKey, timeZone: ctx.timeZone },
        i18n,
      );
    }, [ctx.locale, ctx.messages, ctx.timeZone, ns, prefix]);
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
  function useI18n<
    NS extends keyof Schemas & string,
    Prefix extends MessagePrefix<Schemas[NS]>,
  >(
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
    const isReady = Boolean(
      ctx.messages[ns] ?? i18n.getCached(ctx.locale as Locale, ns as keyof Schemas & string),
    );
    return useMemo(() => ({ ...controls, t, isReady }), [controls, isReady, t]);
  }

  function NamespaceProvider<NS extends keyof Schemas & string>({
    namespace,
    locale,
    messages,
    children,
  }: {
    namespace: NS;
    locale?: Locale;
    messages?: MessageTree;
    children: ReactNode;
  }) {
    return createElement(I18nNamespaceProvider, { namespace, locale, messages, children });
  }

  return {
    I18nProvider: I18nProvider<Locale, Schemas>,
    NamespaceProvider,
    useLocale,
    useTranslations,
    useI18n,
  };
}

export type { MessageParamValue };
