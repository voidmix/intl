import type { LoaderContext, MessageTree } from "./types";

/** Validate JSON before making any part of a remote catalog visible. */
export function assertMessageTree(value: unknown, path = ""): asserts value is MessageTree {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    throw new TypeError(`Expected a message object at ${path || "<root>"}`);
  }
  for (const [key, child] of Object.entries(value)) {
    if (typeof child !== "string") assertMessageTree(child, path ? path + "." + key : key);
  }
}

export interface HttpLoaderOptions<T extends MessageTree> {
  fetch?: (input: string | URL, init: RequestInit) => Promise<Response>;
  init?: Omit<RequestInit, "signal">;
  /** Optional last-known-good JSON. Partition the key by tenant and catalog version. */
  offline?: {
    key: (context: LoaderContext) => string;
    getItem(key: string): string | null | Promise<string | null>;
    setItem(key: string, value: string): unknown;
  };
  /** Optional application-level schema check after JSON shape validation. */
  validate?: (value: MessageTree) => T;
}

type CatalogURL = string | URL | ((context: LoaderContext) => string | URL);
export function httpLoader<T extends MessageTree>(
  url: CatalogURL,
  options: HttpLoaderOptions<T> & { validate: (tree: MessageTree) => T },
): (context: LoaderContext) => Promise<T>;
export function httpLoader(
  url: CatalogURL,
  options?: HttpLoaderOptions<MessageTree>,
): (context: LoaderContext) => Promise<MessageTree>;
export function httpLoader(url: CatalogURL, options: HttpLoaderOptions<MessageTree> = {}) {
  function validate(value: unknown) {
    assertMessageTree(value);
    return options.validate ? options.validate(value) : value;
  }
  return async (context: LoaderContext): Promise<MessageTree> => {
    const { offline } = options;
    const key = offline?.key(context);
    const target = typeof url === "function" ? url(context) : url;
    let response: Response;
    try {
      response = await (options.fetch ?? globalThis.fetch)(target, {
        ...options.init,
        signal: context.signal,
      });
    } catch (error) {
      if (offline && key && !context.signal.aborted) {
        try {
          const raw = await offline.getItem(key);
          if (raw && !context.signal.aborted) return validate(JSON.parse(raw));
        } catch {
          /* Ignore corrupt or unavailable offline data. */
        }
      }
      throw error;
    }
    if (!response.ok) throw new Error(`Catalog request failed (${response.status})`);
    const value = await response.json();
    const tree = validate(value);
    if (offline && key && !context.signal.aborted) {
      try {
        await offline.setItem(key, JSON.stringify(value));
      } catch {
        /* A storage failure does not invalidate a successful fetch. */
      }
    }
    return tree;
  };
}
