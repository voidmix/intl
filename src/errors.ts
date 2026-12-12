import type { PrimitiveType } from "intl-messageformat";

export type ErrorCodeMap<Key extends string = string> = Readonly<Record<string, Key>>;

export type SafeErrorValues = Record<string, string | number | boolean | null | Date>;

export interface LocalizedErrorDetails {
  readonly code: string;
  readonly values?: SafeErrorValues;
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function readOwn(record: unknown, key: string): unknown {
  if (typeof record !== "object" || !record || !Object.hasOwn(record, key)) return undefined;
  return (record as Record<string, unknown>)[key];
}

function isSafePrimitiveValue(value: unknown): value is SafeErrorValues[string] {
  if (typeof value === "string" || typeof value === "boolean" || value === null) return true;
  if (typeof value === "number") return Number.isFinite(value);
  return value instanceof Date && Number.isFinite(value.valueOf());
}

/**
 * Safely reads a structured error code from an unknown error object.
 * Supports `{ code }`, `{ data: { code } }` (oRPC / tRPC), and `{ data: { error: { code } } }`.
 */
export function readErrorCode(error: unknown): string | undefined {
  return readErrorDetails(error)?.code;
}

/**
 * Safely extracts `{ code, values? }` from an unknown error object while discarding
 * prototype-pollution keys and untrusted non-primitive values. Never exposes raw diagnostic prose.
 */
export function readErrorDetails(error: unknown): LocalizedErrorDetails | undefined {
  try {
    const data = readOwn(error, "data");
    for (const source of [readOwn(data, "error"), data, error]) {
      const code = readOwn(source, "code");
      if (typeof code !== "string" || !code) continue;

      const values = readOwn(source, "values");
      if (!values || typeof values !== "object" || Array.isArray(values)) return { code };

      const entries = Object.entries(values).filter(
        (entry): entry is [string, SafeErrorValues[string]] =>
          !UNSAFE_KEYS.has(entry[0]) && isSafePrimitiveValue(entry[1]),
      );
      return entries.length ? { code, values: Object.fromEntries(entries) } : { code };
    }
    return undefined;
  } catch {
    // Error-like values may be proxies or objects with throwing getters.
    return undefined;
  }
}

export type ErrorTranslator = (
  key: string,
  values?: Readonly<Record<string, PrimitiveType>>,
) => string;

type TypedTranslator = ((...args: never[]) => string) & { raw(key: string): string | undefined };
type TranslationKey<T extends TypedTranslator> = Extract<Parameters<T>[0], string>;

function mappedKey(code: string | undefined, keys: ErrorCodeMap) {
  return code && Object.hasOwn(keys, code) ? keys[code] : undefined;
}

/**
 * Translates an unknown error using a code-to-message-key mapping and sanitized primitive values.
 * Falls back to `fallbackKey` when the error has no recognized code.
 */
export function translateErrorCode<T extends TypedTranslator>(
  error: unknown,
  translator: T,
  errorKeys: ErrorCodeMap<TranslationKey<T>>,
  ...fallback: "unknown" extends TranslationKey<T>
    ? [fallbackKey?: TranslationKey<T>]
    : [fallbackKey: TranslationKey<T>]
): string;
export function translateErrorCode(
  error: unknown,
  translator: ErrorTranslator,
  errorKeys: ErrorCodeMap,
  fallbackKey?: string,
): string;
export function translateErrorCode(
  error: unknown,
  translator: (...args: never[]) => string,
  errorKeys: ErrorCodeMap,
  fallbackKey = "unknown",
): string {
  const details = readErrorDetails(error);
  const key = mappedKey(details?.code, errorKeys) ?? fallbackKey;
  return (translator as ErrorTranslator)(key, details?.values);
}

/**
 * Translates an unknown error only when its code exists in `errorKeys`; otherwise returns `null`.
 */
export function translateKnownErrorCode<T extends TypedTranslator>(
  error: unknown,
  translator: T,
  errorKeys: ErrorCodeMap<TranslationKey<T>>,
): string | null;
export function translateKnownErrorCode(
  error: unknown,
  translator: ErrorTranslator,
  errorKeys: ErrorCodeMap,
): string | null;
export function translateKnownErrorCode(
  error: unknown,
  translator: (...args: never[]) => string,
  errorKeys: ErrorCodeMap,
): string | null {
  const details = readErrorDetails(error);
  const key = mappedKey(details?.code, errorKeys);
  return key ? (translator as ErrorTranslator)(key, details?.values) : null;
}
