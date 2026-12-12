import type { MessageLoader, MessageTree } from "./types";

export type I18nEvent<L extends string = string> = { locale: L; namespace: string } & (
  | { type: "loadSuccess" | "loadError"; attempts: number; durationMs: number }
  | { type: "cacheHit" | "invalidated" }
  | { type: "catalogUpdated"; refresh: boolean }
  | { type: "missingKey" | "formatError"; key: string }
  | { type: "fallbackUsed"; key: string; sourceLocale: L }
);

export interface CacheOptions {
  /** Milliseconds. Expiry is checked on access. */
  ttl?: number;
  staleWhileRevalidate?: boolean;
  /** Maximum number of lazy or primed catalogs held by the instance. */
  maxEntries?: number;
}

export interface LoadOptions {
  /** Cancels this caller. Shared requests continue for other consumers. */
  signal?: AbortSignal;
}

export interface LoadErrorInfo<Locale extends string> {
  readonly locale: Locale;
  readonly namespace: string;
  readonly attempts: number;
}

export interface LoadingPolicy<L extends string> {
  cache?: CacheOptions;
  loadRetries?: number;
  loadTimeout?: number;
  retryDelay?: number | ((failedAttempt: number) => number);
  onLoadError?: (error: Error, info: LoadErrorInfo<L>) => void;
}

function withSignal<T>(promise: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export function createCatalogCache<L extends string>(
  policy: LoadingPolicy<L>,
  find: (locale: L, namespace: string) => MessageLoader | undefined,
  emit: (event: I18nEvent<L>) => void,
) {
  const { ttl = Infinity, maxEntries = Infinity, staleWhileRevalidate } = policy.cache ?? {};
  const { loadRetries = 0, loadTimeout = 0, retryDelay = 0 } = policy;
  if (!Number.isSafeInteger(loadRetries) || loadRetries < 0)
    throw new RangeError("loadRetries must be a non-negative integer");
  if (
    !(ttl >= 0) ||
    !(maxEntries > 0) ||
    (maxEntries !== Infinity && !Number.isSafeInteger(maxEntries))
  )
    throw new RangeError("Invalid cache ttl or maxEntries");
  if (typeof retryDelay === "number" && (!Number.isFinite(retryDelay) || retryDelay < 0))
    throw new RangeError("Invalid retryDelay");
  if (!Number.isFinite(loadTimeout) || loadTimeout < 0) throw new RangeError("Invalid loadTimeout");

  const cache = new Map<string, { tree: MessageTree; expires: number }>();
  const pending = new Map<string, { promise: Promise<MessageTree>; controller: AbortController }>();
  const keyOf = (locale: L, ns: string) => locale + "\0" + ns;

  function get(locale: L, namespace: string) {
    const key = keyOf(locale, namespace);
    const entry = cache.get(key);
    if (entry) {
      if (maxEntries < Infinity) {
        cache.delete(key);
        cache.set(key, entry);
      }
      return entry;
    }
    const inline = find(locale, namespace);
    if (inline && typeof inline !== "function") return { tree: inline, expires: Infinity };
  }

  function store(locale: L, namespace: string, tree: MessageTree, refresh = true) {
    const key = keyOf(locale, namespace);
    cache.delete(key);
    if (cache.size >= maxEntries) cache.delete(cache.keys().next().value!);
    cache.set(key, { tree, expires: Date.now() + ttl });
    emit({ type: "catalogUpdated", locale, namespace, refresh });
  }

  function invalidate(locale: L, namespace: string, notify = true) {
    const key = keyOf(locale, namespace);
    cache.delete(key);
    const active = pending.get(key);
    pending.delete(key);
    active?.controller.abort();
    if (notify) emit({ type: "invalidated", locale, namespace });
  }

  function load(
    locale: L,
    namespace: string,
    force: boolean,
    signal?: AbortSignal,
  ): Promise<MessageTree> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const key = keyOf(locale, namespace);
    const entry = get(locale, namespace);
    const info = { locale, namespace };
    if (!force && entry && entry.expires > Date.now()) {
      emit({ ...info, type: "cacheHit" });
      return Promise.resolve(entry.tree);
    }
    const loader = find(locale, namespace);
    if (!loader) return Promise.reject(new Error(`Missing loader for ${locale}/${namespace}`));
    if (typeof loader !== "function") {
      if (force || cache.has(key)) store(locale, namespace, loader);
      return Promise.resolve(loader);
    }
    const existing = pending.get(key);
    if (force && existing) {
      pending.delete(key);
      existing.controller.abort();
    }

    function start(fetchTree: Exclude<MessageLoader, MessageTree>) {
      const controller = new AbortController();
      const started = Date.now();
      const current = () => pending.get(key)?.controller === controller;
      const promise = Promise.resolve().then(async () => {
        try {
          for (let attempt = 1; ; attempt++) {
            const abort = new AbortController();
            const cancel = () => abort.abort();
            if (controller.signal.aborted) cancel();
            controller.signal.addEventListener("abort", cancel, { once: true });
            const timer = loadTimeout
              ? setTimeout(
                  () => abort.abort(new Error(`Catalog load timed out after ${loadTimeout}ms`)),
                  loadTimeout,
                )
              : undefined;
            try {
              const result = fetchTree({ ...info, attempt, signal: abort.signal });
              const tree = await (loadTimeout
                ? withSignal(Promise.resolve(result), abort.signal)
                : result);
              if (current()) {
                pending.delete(key);
                store(locale, namespace, tree, force || !!entry);
                emit({
                  ...info,
                  type: "loadSuccess",
                  attempts: attempt,
                  durationMs: Date.now() - started,
                });
              }
              return tree;
            } catch (cause) {
              if (!current()) throw cause;
              if (attempt <= loadRetries) {
                const delay = typeof retryDelay === "function" ? retryDelay(attempt) : retryDelay;
                clearTimeout(timer);
                if (delay > 0) {
                  let wake: ReturnType<typeof setTimeout> | undefined;
                  try {
                    await withSignal(
                      new Promise<void>((r) => {
                        wake = setTimeout(r, delay);
                      }),
                      controller.signal,
                    );
                  } finally {
                    clearTimeout(wake);
                  }
                }
                continue;
              }
              pending.delete(key);
              emit({
                ...info,
                type: "loadError",
                attempts: attempt,
                durationMs: Date.now() - started,
              });
              try {
                await policy.onLoadError?.(
                  cause instanceof Error ? cause : new Error(String(cause)),
                  { ...info, attempts: attempt },
                );
              } catch {
                /* Reporting must preserve the loader error. */
              }
              throw cause;
            } finally {
              clearTimeout(timer);
              controller.signal.removeEventListener("abort", cancel);
            }
          }
        } finally {
          if (current()) pending.delete(key);
        }
      });
      pending.set(key, { promise, controller });
      return promise;
    }

    const promise = (!force && existing?.promise) || start(loader);
    if (entry && !force && staleWhileRevalidate) {
      void promise.catch(() => undefined);
      return Promise.resolve(entry.tree);
    }
    return signal ? withSignal(promise, signal) : promise;
  }

  return {
    load,
    invalidate,
    peek: (locale: L, namespace: string) => get(locale, namespace)?.tree,
    fresh: (locale: L, namespace: string) => (get(locale, namespace)?.expires ?? 0) > Date.now(),
    prime(locale: L, namespace: string, tree: MessageTree) {
      invalidate(locale, namespace, false);
      store(locale, namespace, tree);
    },
    clear() {
      const active = [...pending.values()];
      cache.clear();
      pending.clear();
      for (const request of active) request.controller.abort();
    },
  };
}
