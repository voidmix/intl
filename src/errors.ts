import type { PrimitiveType } from "intl-messageformat";

export type ErrorCodeMap = Readonly<Record<string, string>>;

export type SafeErrorValues = Record<string, string | number | boolean | null | Date>;

export interface LocalizedErrorDetails {
  readonly code: string;
  readonly values?: SafeErrorValues;
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function readOwn(record: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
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
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const record = error as Record<string, unknown>;
    const directCode = readOwn(record, "code");
    const data = readOwn(record, "data");
    const dataRecord =
      typeof data === "object" && data !== null ? (data as Record<string, unknown>) : undefined;
    const nestedError = dataRecord ? readOwn(dataRecord, "error") : undefined;
    const nestedRecord =
      typeof nestedError === "object" && nestedError !== null
        ? (nestedError as Record<string, unknown>)
        : undefined;

    const source = nestedRecord ?? dataRecord ?? record;
    const sourceCode = readOwn(source, "code");
    const dataCode = dataRecord ? readOwn(dataRecord, "code") : undefined;

    const code =
      typeof sourceCode === "string"
        ? sourceCode
        : typeof dataCode === "string"
          ? dataCode
          : typeof directCode === "string"
            ? directCode
            : undefined;
    if (!code) return undefined;

    const rawValues = readOwn(source, "values");
    if (!rawValues || typeof rawValues !== "object" || Array.isArray(rawValues)) {
      return { code };
    }

    const safeValues: SafeErrorValues = {};
    let hasAny = false;
    for (const [key, value] of Object.entries(rawValues)) {
      if (UNSAFE_KEYS.has(key) || !isSafePrimitiveValue(value)) continue;
      Object.defineProperty(safeValues, key, {
        configurable: true,
        enumerable: true,
        value,
        writable: true,
      });
      hasAny = true;
    }

    return hasAny ? { code, values: safeValues } : { code };
  } catch {
    // Error-like values may be proxies or objects with throwing getters.
    return undefined;
  }
}

export type ErrorTranslator = (
  key: string,
  values?: Readonly<Record<string, PrimitiveType>>,
) => string;

/**
 * Translates an unknown error using a code-to-message-key mapping and sanitized primitive values.
 * Falls back to `fallbackKey` when the error has no recognized code.
 */
export function translateErrorCode(
  error: unknown,
  translator: ErrorTranslator,
  errorKeys: ErrorCodeMap,
  fallbackKey = "unknown",
): string {
  const details = readErrorDetails(error);
  const code = details?.code;
  const key =
    code && Object.prototype.hasOwnProperty.call(errorKeys, code)
      ? (errorKeys[code] ?? fallbackKey)
      : fallbackKey;
  return translator(key, details?.values);
}

/**
 * Translates an unknown error only when its code exists in `errorKeys`; otherwise returns `null`.
 */
export function translateKnownErrorCode(
  error: unknown,
  translator: ErrorTranslator,
  errorKeys: ErrorCodeMap,
): string | null {
  const details = readErrorDetails(error);
  const code = details?.code;
  if (!code || !Object.prototype.hasOwnProperty.call(errorKeys, code)) return null;
  const key = errorKeys[code];
  return key ? translator(key, details?.values) : null;
}
