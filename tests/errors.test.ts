import { describe, expect, test } from "bun:test";
import {
  createI18n,
  readErrorCode,
  readErrorDetails,
  translateErrorCode,
  translateKnownErrorCode,
} from "../src/core";

describe("safe structured error-code localization", () => {
  test("extracts error codes from direct, oRPC data, and nested data.error envelopes", () => {
    expect(readErrorCode({ code: "rate_limited" })).toBe("rate_limited");
    expect(readErrorCode({ data: { code: "merge_conflict" } })).toBe("merge_conflict");
    expect(readErrorCode({ data: { error: { code: "quota_exceeded" } } })).toBe("quota_exceeded");
    expect(readErrorCode(null)).toBeUndefined();
    expect(readErrorCode("raw server stack trace")).toBeUndefined();
  });

  test("sanitizes values, blocks prototype pollution, and survives throwing proxies", () => {
    const validDate = new Date("2026-12-06T00:00:00Z");
    const invalidDate = new Date("not-a-date");
    const payload = JSON.parse(
      '{"data":{"error":{"code":"limit","values":{"__proto__":{"polluted":true},"constructor":"bad","limit":50,"nanVal":null,"repo":"kipivo","nested":{"secret":true}}}}}',
    );
    payload.data.error.values.invalidNum = Number.NaN;
    payload.data.error.values.infNum = Number.POSITIVE_INFINITY;
    payload.data.error.values.validDate = validDate;
    payload.data.error.values.invalidDate = invalidDate;

    const details = readErrorDetails(payload);
    expect(details).toEqual({
      code: "limit",
      values: {
        limit: 50,
        nanVal: null,
        repo: "kipivo",
        validDate,
      },
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    // Throwing proxy must not throw
    const evilProxy = new Proxy(
      {},
      {
        get() {
          throw new Error("getter exploded");
        },
        getOwnPropertyDescriptor() {
          throw new Error("descriptor exploded");
        },
      },
    );
    expect(readErrorDetails(evilProxy)).toBeUndefined();
  });

  test("translates known and unknown error codes without exposing raw server prose", async () => {
    const i18n = createI18n({
      locales: ["en", "zh"] as const,
      defaultLocale: "en",
      messages: {
        en: {
          errors: {
            unknown: "Something went wrong.",
            rateLimit: "Rate limit exceeded ({limit} requests).",
            conflict: "Merge conflict detected.",
          },
        } as const,
        zh: {
          errors: {
            unknown: "操作失败，请稍后重试。",
            rateLimit: "触发频率限制（最多 {limit} 次请求）。",
            conflict: "检测到合并冲突。",
          },
        } as const,
      },
    });

    const zhPayload = await i18n.load("zh");
    const t = i18n.createTranslator("zh", "default", zhPayload.messages, undefined, {
      prefix: "errors",
    });
    const errorMap = {
      rate_limited: "rateLimit",
      merge_conflict: "conflict",
    } as const;

    if (false) {
      // @ts-expect-error typo in a scoped key
      translateErrorCode({}, t, { bad: "rateLmit" });
      // @ts-expect-error unknown fallback key
      translateErrorCode({}, t, errorMap, "missing");
      // @ts-expect-error unknown mapped key
      translateKnownErrorCode({}, t, { bad: "missing" });
    }

    expect(
      translateErrorCode(
        { data: { error: { code: "rate_limited", values: { limit: 100 } } } },
        t,
        errorMap,
      ),
    ).toBe("触发频率限制（最多 100 次请求）。");

    expect(translateErrorCode(new Error("SQL syntax error at line 42"), t, errorMap)).toBe(
      "操作失败，请稍后重试。",
    );

    expect(translateKnownErrorCode({ data: { code: "merge_conflict" } }, t, errorMap)).toBe(
      "检测到合并冲突。",
    );

    expect(translateKnownErrorCode({ data: { code: "unmapped_code" } }, t, errorMap)).toBeNull();
  });
});
