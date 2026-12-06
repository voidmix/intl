import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createI18n,
  createIntlFormatters,
  parseMarkupDetailed,
  stripMarkup,
} from "../src/core";
import { detectClientLocale, renderMarkup } from "../src/react";
import {
  getAlternateLinks,
  localizePathname,
  parseAcceptLanguage,
  parseLocaleCookie,
  resolveRequestLocale,
  resolveRequestLocaleHint,
  stripLocaleFromPathname,
} from "../src/server";

describe("markup parsing & rendering edge cases", () => {
  test("supports nested tags, self-closing tags with spaces, and degrades malformed markup safely", () => {
    const nested = renderToStaticMarkup(
      renderMarkup("Hello <outer><inner>world</inner></outer><br />!", {
        outer: (c) => <section>{c}</section>,
        inner: (c) => <strong>{c}</strong>,
        br: () => <br />,
      }),
    );
    expect(nested).toBe("Hello <section><strong>world</strong></section><br/>!");

    const unclosed = parseMarkupDetailed("Before <bold>unclosed text");
    expect(unclosed.malformed).toBe(true);
    expect(stripMarkup("Before <bold>unclosed text")).toBe("Before <bold>unclosed text");

    const strayClose = parseMarkupDetailed("Text </bold> after");
    expect(strayClose.malformed).toBe(true);
    expect(stripMarkup("Text </bold> after")).toBe("Text </bold> after");

    const withSpaceSelfClose = parseMarkupDetailed("Line 1<br />Line 2");
    expect(withSpaceSelfClose.malformed).toBe(false);
    expect(withSpaceSelfClose.tags).toEqual(["br"]);
  });
});

describe("fallbackLocales, onMissingKey, and Intl formatters", () => {
  test("resolves fallbackLocales chain before defaultLocale and invokes onMissingKey", async () => {
    const missingEvents: Array<{ locale: string; namespace: string; key: string }> = [];
    const regional = createI18n({
      locales: ["en", "zh-TW", "zh-HK"] as const,
      defaultLocale: "en",
      fallbackLocales: {
        "zh-HK": ["zh-TW"],
      },
      onMissingKey(info) {
        missingEvents.push(info);
        return `[missing:${info.key}]`;
      },
      messages: {
        en: { a: "A-en", b: "B-en", c: "C-en" } as const,
        "zh-TW": { a: "A-tw", b: "B-tw" } as never,
        "zh-HK": { a: "A-hk" } as never,
      },
    });

    await Promise.all([regional.load("en"), regional.load("zh-TW"), regional.load("zh-HK")]);
    const hkPayload = await regional.load("zh-HK");
    const t = regional.createTranslator("zh-HK", "default", hkPayload.messages);

    expect(t("a")).toBe("A-hk");
    expect(t("b")).toBe("B-tw"); // from fallbackLocales["zh-HK"] -> "zh-TW"
    expect(t("c")).toBe("C-en"); // from defaultLocale -> "en"
    expect((t as unknown as (k: string) => string)("unknownKey")).toBe("[missing:unknownKey]");
    expect(missingEvents).toEqual([{ locale: "zh-HK", namespace: "default", key: "unknownKey" }]);
  });

  test("formats numbers, dates, relative time, and lists across locales with cached formatters", () => {
    const enFmt = createIntlFormatters("en");
    const zhFmt = createIntlFormatters("zh");
    const arFmt = createIntlFormatters("ar");

    expect(enFmt.number(12345.6)).toBe("12,345.6");
    expect(enFmt.number(12345.6)).toBe("12,345.6"); // cache hit
    expect(zhFmt.list(["A", "B", "C"], { type: "conjunction" })).toContain("A");
    expect(enFmt.relativeTime(-2, "day", { numeric: "auto" })).toBe("2 days ago");
    expect(arFmt.number(42)).toBeTruthy();
    expect(enFmt.date(Date.UTC(2026, 0, 15), { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" })).toBe(
      "Jan 15, 2026",
    );
  });

  test("applies configured timeZone consistently to ICU dates and Intl formatters (SSR hydration safety)", async () => {
    const midnightBoundary = new Date("2026-12-31T23:30:00Z");

    const utcI18n = createI18n({
      locales: ["en"] as const,
      defaultLocale: "en",
      timeZone: "UTC",
      messages: {
        en: {
          renews: "Renews on {date, date, medium}",
          contraction: "Don't worry, it's saved.",
        } as const,
      },
    });
    const tokyoI18n = createI18n({
      locales: ["en"] as const,
      defaultLocale: "en",
      timeZone: "Asia/Tokyo",
      messages: {
        en: {
          renews: "Renews on {date, date, medium}",
        } as const,
      },
    });

    const [utcPayload, tokyoPayload] = await Promise.all([utcI18n.load("en"), tokyoI18n.load("en")]);
    const tUtc = utcI18n.createTranslator("en", "default", utcPayload.messages);
    const tTokyo = tokyoI18n.createTranslator("en", "default", tokyoPayload.messages);

    // Same instant formats to Dec 31 in UTC and Jan 1 in Asia/Tokyo — zero server/client drift!
    expect(tUtc("renews", { date: midnightBoundary })).toBe("Renews on Dec 31, 2026");
    expect(tTokyo("renews", { date: midnightBoundary })).toBe("Renews on Jan 1, 2027");
    expect(utcI18n.createFormatters("en").date(midnightBoundary, { dateStyle: "medium" })).toBe(
      "Dec 31, 2026",
    );
    expect(tokyoI18n.createFormatters("en").date(midnightBoundary, { dateStyle: "medium" })).toBe(
      "Jan 1, 2027",
    );
    // English contractions stay untouched on the O(1) fast path
    expect(tUtc("contraction")).toBe("Don't worry, it's saved.");
  });

  test("recovers gracefully via onError instead of crashing on malformed runtime ICU messages", async () => {
    const errors: Array<{ key: string; message: string }> = [];
    const resilient = createI18n({
      locales: ["en"] as const,
      defaultLocale: "en",
      onError(error, info) {
        errors.push({ key: info.key, message: error.message });
        return `[fallback:${info.key}]`;
      },
      messages: {
        en: {
          broken: "Unclosed {brace",
          needsName: "Hello {name}",
        } as const,
      },
    });

    const payload = await resilient.load("en");
    const t = resilient.createTranslator("en", "default", payload.messages);

    expect(t("broken")).toBe("[fallback:broken]");
    expect((t as unknown as (k: string) => string)("needsName")).toBe("[fallback:needsName]");
    expect(errors.length).toBe(2);
    expect(errors[0]!.key).toBe("broken");
    expect(errors[1]!.key).toBe("needsName");
  });

  test("supports scoped prefix translators and fire-and-forget preload()", async () => {
    let loadedJa = 0;
    const scopedI18n = createI18n({
      locales: ["en", "ja"] as const,
      defaultLocale: "en",
      namespaces: {
        settings: {
          en: {
            billing: {
              plan: "Plan: {plan} ({price, number, ::currency/USD})",
              seats: "{count, plural, one {# seat} other {# seats}}",
            },
          } as const,
          ja: async () => {
            loadedJa++;
            return {
              billing: {
                plan: "プラン: {plan} ({price, number, ::currency/USD})",
                seats: "{count, plural, other {# 席}}",
              },
            } as const;
          },
        },
      },
    });

    scopedI18n.preload("ja", ["settings"]);
    await Bun.sleep(15);
    expect(loadedJa).toBe(1);
    expect(scopedI18n.getCached("ja", "settings")).toBeDefined();

    const enPayload = await scopedI18n.load("en", ["settings"]);
    const tBilling = scopedI18n.createTranslator("en", "settings", enPayload.messages, undefined, {
      prefix: "billing",
    });
    expect(tBilling("plan", { plan: "Pro", price: 29 })).toBe("Plan: Pro ($29.00)");
    expect(tBilling("seats", { count: 3 })).toBe("3 seats");
    expect(tBilling.has("plan")).toBe(true);
    expect(tBilling.has("nonexistent")).toBe(false);
  });
});

describe("server pathname, SEO hreflang, cookie & Accept-Language edge cases", () => {
  const locales = ["en", "zh", "ja", "ar"] as const;

  test("strips and localizes pathnames and generates SEO hreflang alternate links", () => {
    expect(stripLocaleFromPathname("/zh/privacy", locales)).toEqual({
      locale: "zh",
      pathname: "/privacy",
    });
    expect(stripLocaleFromPathname("/ja", locales)).toEqual({
      locale: "ja",
      pathname: "/",
    });
    expect(stripLocaleFromPathname("/console/settings", locales)).toEqual({
      locale: undefined,
      pathname: "/console/settings",
    });

    expect(localizePathname("/privacy", "ja", { locales, defaultLocale: "en" })).toBe("/ja/privacy");
    expect(
      localizePathname("/ja/privacy", "en", {
        locales,
        defaultLocale: "en",
        prefixDefaultLocale: false,
      }),
    ).toBe("/privacy");

    const links = getAlternateLinks("/zh/terms", {
      origin: "https://kipivo.com/",
      locales,
      defaultLocale: "en",
    });
    expect(links).toEqual([
      { rel: "alternate", hrefLang: "en", href: "https://kipivo.com/en/terms" },
      { rel: "alternate", hrefLang: "zh", href: "https://kipivo.com/zh/terms" },
      { rel: "alternate", hrefLang: "ja", href: "https://kipivo.com/ja/terms" },
      { rel: "alternate", hrefLang: "ar", href: "https://kipivo.com/ar/terms" },
      { rel: "alternate", hrefLang: "x-default", href: "https://kipivo.com/en/terms" },
    ]);
  });

  test("handles duplicate/empty cookies, q=0 exclusions, and relative request URLs", () => {
    expect(parseLocaleCookie("locale=; locale=invalid; locale=zh", { locales })).toBe("zh");
    expect(parseAcceptLanguage("zh-CN;q=0, ja;q=0.5, *;q=0.1", locales)).toBe("ja");
    expect(parseAcceptLanguage("fr;q=notanumber, ar-EG;q=0.8", locales)).toBe("ar");

    const relativeRes = resolveRequestLocale(
      { url: "/console?tab=runs", headers: new Headers({ "accept-language": "ja-JP,ja;q=0.9" }) },
      { locales, defaultLocale: "en" },
    );
    expect(relativeRes.locale).toBe("ja");
    expect(relativeRes.source).toBe("header");

    // resolveRequestLocaleHint returns undefined when request provides no supported locale
    expect(
      resolveRequestLocaleHint(new Headers({ "accept-language": "de-DE,fr;q=0.8" }), { locales }),
    ).toBeUndefined();
    expect(
      resolveRequestLocaleHint(new Headers({ cookie: "locale=zh" }), { locales }),
    ).toBe("zh");
    expect(
      resolveRequestLocaleHint(new Headers({ "accept-language": "ar-SA,ar;q=0.9" }), { locales }),
    ).toBe("ar");
  });

  test("detectClientLocale supports custom storageAdapter (React Native / SecureStore)", () => {
    const i18n = createI18n({
      locales,
      defaultLocale: "en",
      messages: { en: { a: "a" }, zh: { a: "a" }, ja: { a: "a" }, ar: { a: "a" } },
    });
    const customStored = detectClientLocale(i18n, {
      storageAdapter: {
        read: () => "ja-JP",
        write() {},
      },
    });
    expect(customStored).toBe("ja");
  });

  test("detectClientLocale prioritizes localStorage -> cookie -> navigator.languages -> default", async () => {
    const i18n = createI18n({
      locales,
      defaultLocale: "en",
      messages: { en: { a: "a" }, zh: { a: "a" }, ja: { a: "a" }, ar: { a: "a" } },
    });

    // SSR safe when window is undefined
    expect(detectClientLocale(i18n)).toBe("en");

    const win = new Window({ url: "http://localhost/" });
    Object.assign(globalThis, { window: win, document: win.document, navigator: win.navigator });
    try {
      // Falls back to navigator.languages
      Object.defineProperty(win.navigator, "languages", { value: ["fr-FR", "ja-JP"], configurable: true });
      expect(detectClientLocale(i18n, { storageKey: "app_locale" })).toBe("ja");

      // Cookie overrides navigator.languages
      win.document.cookie = "app_locale=ar; Path=/";
      expect(detectClientLocale(i18n, { storageKey: "app_locale" })).toBe("ar");

      // localStorage overrides cookie
      win.localStorage.setItem("app_locale", "zh");
      expect(detectClientLocale(i18n, { storageKey: "app_locale" })).toBe("zh");
    } finally {
      await win.happyDOM.close();
      delete (globalThis as Record<string, unknown>).window;
      delete (globalThis as Record<string, unknown>).document;
    }
  });
});
