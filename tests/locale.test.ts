import { expect, test } from "bun:test";
import { createI18n, detectClientLocale, detectClientLocaleAsync, matchLocale } from "../src";
import {
  parseAcceptLanguage,
  parseLocaleCookie,
  resolveRequestLocale,
  resolveRequestLocaleHint,
} from "../src/server";

const locales = ["en", "zh-CN"] as const;

test("malformed preferences never win a match by language prefix", async () => {
  const i18n = createI18n({
    locales,
    defaultLocale: "en",
    messages: { en: {}, "zh-CN": {} },
  });
  for (const value of ["zh-CN%", "zh-X...", "zh--CN", "zh-x", "zh-CN\0"]) {
    expect(matchLocale(value, locales)).toBeUndefined();
    const storageAdapter = { read: () => value, write() {} };
    expect(detectClientLocale(i18n, { storageAdapter })).toBe("en");
    expect(await detectClientLocaleAsync(i18n, { storageAdapter })).toBe("en");
  }
  for (const value of ["zh-CN%", "zh-X...", "zh-CN%00", "zh--CN", "zh-X"]) {
    const cookie = "locale=" + value;
    expect(parseLocaleCookie(cookie, { locales })).toBeUndefined();
    expect(parseLocaleCookie(cookie + "; locale=en-GB", { locales })).toBe("en");
    const request = { url: "/", headers: new Headers({ cookie, "accept-language": "en-US" }) };
    expect(resolveRequestLocale(request, { locales, defaultLocale: "zh-CN" }).source).toBe("header");
  }
});

test("valid regional aliases, encoded cookies and explicitly configured custom names still work", () => {
  expect(matchLocale("zh_Hans_CN", locales)).toBe("zh-CN");
  expect(matchLocale("en-GB-u-ca-gregory", locales)).toBe("en");
  expect(matchLocale("en-demo", ["en", "en-demo"])).toBe("en-demo");
  expect(parseLocaleCookie("locale=zh%2DCN", { locales })).toBe("zh-CN");
});

test("wildcards cover remaining languages without overriding weights or exclusions", () => {
  for (const [header, expected] of [
    ["en;q=0, *;q=1", "zh-CN"],
    ["en;q=0.000, zh-CN;q=invalid, *;q=0.8", "zh-CN"],
    ["de, *;q=0.8, en;q=0", "zh-CN"],
    ["en;q=0.2, *;q=0.8", "zh-CN"],
    ["zh;q=0.8, *;q=0.1", "zh-CN"],
    ["zh;q=0, *", "en"],
    ["zh-Hans-CN, *;q=0", "zh-CN"],
    ["en-US;q=0, *", "zh-CN"],
    ["en;q=0, zh;q=0, *", undefined],
    ["*;q=0", undefined],
  ] as const) {
    expect(parseAcceptLanguage(header, locales)).toBe(expected);
  }
  expect(parseAcceptLanguage("en;q=0, *", ["en-US", "en-GB", "fr"])).toBe("fr");
  expect(parseAcceptLanguage("en-US;q=0, *", ["en-US", "en-GB", "fr"])).toBe("en-GB");
  expect(parseAcceptLanguage("en;q=0, *", ["en"])).toBeUndefined();
  const headers = new Headers({ "accept-language": "*" });
  expect(resolveRequestLocaleHint(headers, { locales })).toBeUndefined();
  expect(resolveRequestLocale({ url: "/", headers }, { locales, defaultLocale: "zh-CN" }).locale).toBe("zh-CN");
});
