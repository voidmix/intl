import { describe, expect, test } from "bun:test";
import { createI18n, stripMarkup } from "../src/core";
import {
  extractLeadingPathLocale,
  getHtmlLocaleProps,
  parseAcceptLanguage,
  parseLocaleCookie,
  resolveRequestLocale,
  serializeLocaleCookie,
} from "../src/server";
import { i18n as playgroundI18n } from "../playground/i18n";

describe("5-language runtime: en, zh, ja, ru, ar", () => {
  test("interpolates params, escaped braces, and nested keys across all 5 languages", async () => {
    const expectations = {
      en: {
        title: "Ship faster with 5 zero-compile languages",
        greeting: "Welcome back, Zack!",
        braces: "Use {variable} syntax in templates for prod.",
        dir: "ltr",
      },
      zh: {
        title: "零编译支持 5 种语言，交付更快",
        greeting: "欢迎回来，Zack！",
        braces: "在 prod 模板中请使用 {variable} 语法。",
        dir: "ltr",
      },
      ja: {
        title: "コンパイル不要で 5 言語に対応",
        greeting: "おかえりなさい、Zackさん！",
        braces: "prod のテンプレートでは {variable} 構文を使用します。",
        dir: "ltr",
      },
      ru: {
        title: "Запускайте быстрее на 5 языках без компиляции",
        greeting: "С возвращением, Zack!",
        braces: "Используйте синтаксис {variable} в шаблонах для prod.",
        dir: "ltr",
      },
      ar: {
        title: "أطلق أسرع مع 5 لغات بدون خطوة ترجمة",
        greeting: "مرحباً بعودتك يا Zack!",
        braces: "استخدم صيغة {variable} في قوالب prod.",
        dir: "rtl",
      },
    } as const;

    for (const locale of playgroundI18n.locales) {
      const payload = await playgroundI18n.load(locale, ["common"]);
      expect(payload.dir).toBe(expectations[locale].dir);

      const t = playgroundI18n.createTranslator(locale, "common", payload.messages);
      expect(t("hero.title", { count: 5 })).toBe(expectations[locale].title);
      expect(t("greeting", { name: "Zack" })).toBe(expectations[locale].greeting);
      expect(t("literalBraces", { env: "prod" })).toBe(expectations[locale].braces);
      expect(t.has("hero.subtitle")).toBe(true);
      expect(t.has("does.not.exist")).toBe(false);
    }
  });

  test("handles Slavic (Russian) 4-form plurals via native Intl.PluralRules", async () => {
    const payload = await playgroundI18n.load("ru", ["common"]);
    const t = playgroundI18n.createTranslator("ru", "common", payload.messages);

    expect(t("files", { count: 0, repo: "kipivo" })).toBe("Нет изменённых файлов в kipivo");
    expect(t("files", { count: 1, repo: "kipivo" })).toBe("Изменён 1 файл в kipivo");
    expect(t("files", { count: 2, repo: "kipivo" })).toBe("Изменено 2 файла в kipivo");
    expect(t("files", { count: 4, repo: "kipivo" })).toBe("Изменено 4 файла в kipivo");
    expect(t("files", { count: 5, repo: "kipivo" })).toBe("Изменено 5 файлов в kipivo");
    expect(t("files", { count: 11, repo: "kipivo" })).toBe("Изменено 11 файлов в kipivo");
    expect(t("files", { count: 21, repo: "kipivo" })).toBe("Изменён 21 файл в kipivo");
    expect(t("files", { count: 22, repo: "kipivo" })).toBe("Изменено 22 файла в kipivo");
    expect(t("files", { count: 25, repo: "kipivo" })).toBe("Изменено 25 файлов в kipivo");
  });

  test("handles Arabic 6-form plurals (zero/one/two/few/many/other) + RTL", async () => {
    const payload = await playgroundI18n.load("ar", ["common"]);
    expect(payload.dir).toBe("rtl");
    expect(getHtmlLocaleProps("ar")).toEqual({ lang: "ar", dir: "rtl" });
    expect(getHtmlLocaleProps("ar-SA")).toEqual({ lang: "ar-SA", dir: "rtl" });
    expect(getHtmlLocaleProps("en")).toEqual({ lang: "en", dir: "ltr" });

    const t = playgroundI18n.createTranslator("ar", "common", payload.messages);
    expect(t("files", { count: 0, repo: "kipivo" })).toBe("لا توجد ملفات معدلة في kipivo");
    expect(t("files", { count: 1, repo: "kipivo" })).toBe("تم تعديل ملف واحد في kipivo");
    expect(t("files", { count: 2, repo: "kipivo" })).toBe("تم تعديل ملفين في kipivo");
    expect(t("files", { count: 3, repo: "kipivo" })).toContain("ملفات في kipivo");
    expect(t("files", { count: 10, repo: "kipivo" })).toContain("ملفات في kipivo");
    expect(t("files", { count: 11, repo: "kipivo" })).toContain("ملفاً في kipivo");
    expect(t("files", { count: 99, repo: "kipivo" })).toContain("ملفاً في kipivo");
    expect(t("files", { count: 100, repo: "kipivo" })).toContain("ملف في kipivo");
  });

  test("handles ICU select, selectordinal, currency skeletons, date formatting, and custom named formats", async () => {
    const [enCommon, zhCommon, enSettings, ruSettings] = await Promise.all([
      playgroundI18n.load("en", ["common"]),
      playgroundI18n.load("zh", ["common"]),
      playgroundI18n.load("en", ["settings"]),
      playgroundI18n.load("ru", ["settings"]),
    ]);

    const tEn = playgroundI18n.createTranslator("en", "common", enCommon.messages);
    const tZh = playgroundI18n.createTranslator("zh", "common", zhCommon.messages);
    const tEnSettings = playgroundI18n.createTranslator("en", "settings", enSettings.messages);
    const tRuSettings = playgroundI18n.createTranslator("ru", "settings", ruSettings.messages);

    // ICU select
    expect(tEn("roleBadge", { role: "admin" })).toBe("Workspace Admin");
    expect(tEn("roleBadge", { role: "member" })).toBe("Team Member");
    expect(tEn("roleBadge", { role: "viewer" })).toBe("Guest");
    expect(tZh("roleBadge", { role: "admin" })).toBe("工作区管理员");

    // ICU selectordinal
    expect(tEn("rank", { place: 1 })).toBe("Ranked 1st overall");
    expect(tEn("rank", { place: 2 })).toBe("Ranked 2nd overall");
    expect(tEn("rank", { place: 3 })).toBe("Ranked 3rd overall");
    expect(tEn("rank", { place: 4 })).toBe("Ranked 4th overall");
    expect(tEn("rank", { place: 21 })).toBe("Ranked 21st overall");
    expect(tZh("rank", { place: 21 })).toBe("综合排名第 21 位");

    // ICU currency skeleton + date
    expect(tEnSettings("billing.plan", { plan: "Pro", price: 29 })).toBe(
      "Current plan: Pro ($29.00/mo)",
    );
    expect(tRuSettings("billing.plan", { plan: "Pro", price: 29 })).toContain("Pro");
    expect(tEnSettings("billing.renewsOn", { date: new Date(Date.UTC(2026, 0, 15)) })).toContain(
      "2026",
    );

    // Custom named ICU formats
    const custom = createI18n({
      locales: ["en"] as const,
      defaultLocale: "en",
      formats: {
        number: {
          compactUsd: { style: "currency", currency: "USD", notation: "compact" },
        },
      },
      messages: {
        en: { revenue: "ARR: {amount, number, compactUsd}" } as const,
      },
    });
    const p = await custom.load("en");
    const tc = custom.createTranslator("en", "default", p.messages);
    expect(tc("revenue", { amount: 1_500_000 })).toBe("ARR: $1.5M");
  });

  test("strips rich markup cleanly for plain-text contexts (emails, notifications, meta)", async () => {
    const payload = await playgroundI18n.load("ja", ["common"]);
    const t = playgroundI18n.createTranslator("ja", "common", payload.messages);
    expect(stripMarkup(t("tos"))).toBe("続行すると、利用規約とプライバシーポリシーに同意したことになります。");
  });

  test("lazily loads ONLY requested (locale, namespace) and deduplicates concurrent loads", async () => {
    const calls: string[] = [];
    const tracked = createI18n({
      locales: ["en", "zh", "ja"] as const,
      defaultLocale: "en",
      namespaces: {
        common: {
          en: async () => {
            calls.push("en:common");
            return { hello: "Hello" } as const;
          },
          zh: async () => {
            calls.push("zh:common");
            await Bun.sleep(15);
            return { hello: "你好" } as const;
          },
          ja: async () => {
            calls.push("ja:common");
            return { hello: "こんにちは" } as const;
          },
        },
        settings: {
          en: async () => {
            calls.push("en:settings");
            return { title: "Settings" } as const;
          },
          zh: async () => {
            calls.push("zh:settings");
            return { title: "设置" } as const;
          },
          ja: async () => {
            calls.push("ja:settings");
            return { title: "設定" } as const;
          },
        },
      },
    });

    // Fire 3 concurrent loads for zh:common -> loader must run only ONCE, and zero other loaders called
    const [a, b, c] = await Promise.all([
      tracked.load("zh", ["common"]),
      tracked.load("zh", ["common"]),
      tracked.load("zh", ["common"]),
    ]);
    expect(calls).toEqual(["zh:common"]);
    expect(a.messages.common).toBe(b.messages.common);
    expect(b.messages.common).toBe(c.messages.common);

    // Subsequent cached load does not call loader again
    await tracked.load("zh", ["common"]);
    expect(calls).toEqual(["zh:common"]);
  });
});

describe("server locale negotiation & CDN cache isolation", () => {
  const locales = ["en", "zh", "ja", "ru", "ar"] as const;

  test("resolves URL-prefixed public routes without setting Vary: Cookie", () => {
    const req = new Request("https://example.com/ja/privacy", {
      headers: {
        cookie: "kipivo_locale=ar",
        "accept-language": "ru-RU,ru;q=0.9",
      },
    });
    const resolved = resolveRequestLocale(req, {
      locales,
      defaultLocale: "en",
      storageKey: "kipivo_locale",
      extractPathLocale: extractLeadingPathLocale,
    });
    expect(resolved).toEqual({
      locale: "ja",
      dir: "ltr",
      source: "path",
      vary: null,
    });
  });

  test("resolves dynamic routes in order: cookie -> Accept-Language -> default with Vary header", () => {
    // 1. Cookie wins over Accept-Language
    const cookieReq = new Request("https://example.com/console", {
      headers: {
        cookie: "other=1; kipivo_locale=ar-SA",
        "accept-language": "zh-CN,zh;q=0.9",
      },
    });
    expect(
      resolveRequestLocale(cookieReq, {
        locales,
        defaultLocale: "en",
        storageKey: "kipivo_locale",
        extractPathLocale: extractLeadingPathLocale,
      }),
    ).toEqual({
      locale: "ar",
      dir: "rtl",
      source: "cookie",
      vary: "Cookie, Accept-Language",
    });

    // 2. Weighted Accept-Language with BCP-47 fallback
    const headerReq = new Request("https://example.com/console", {
      headers: {
        "accept-language": "de-DE,de;q=0.9,zh-Hans-SG;q=0.8,en;q=0.7",
      },
    });
    expect(
      resolveRequestLocale(headerReq, {
        locales,
        defaultLocale: "en",
        storageKey: "kipivo_locale",
      }),
    ).toEqual({
      locale: "zh",
      dir: "ltr",
      source: "header",
      vary: "Cookie, Accept-Language",
    });

    // 3. Default fallback
    const fallbackReq = new Request("https://example.com/console", {
      headers: { "accept-language": "fr-FR,es;q=0.8" },
    });
    expect(
      resolveRequestLocale(fallbackReq, {
        locales,
        defaultLocale: "en",
      }),
    ).toEqual({
      locale: "en",
      dir: "ltr",
      source: "default",
      vary: "Cookie, Accept-Language",
    });
  });

  test("parses and serializes locale cookies safely", () => {
    const serialized = serializeLocaleCookie("zh", {
      storageKey: "kipivo_locale",
      secure: true,
    });
    expect(serialized).toBe("kipivo_locale=zh; Path=/; Max-Age=31536000; SameSite=Lax; Secure");
    expect(parseLocaleCookie(serialized, { locales, storageKey: "kipivo_locale" })).toBe("zh");
    expect(parseAcceptLanguage("pt-BR;q=0.9, ru-RU;q=0.7, ja;q=0.8", locales)).toBe("ja");
  });
});
