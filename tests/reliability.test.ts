import { expect, test } from "bun:test";
import {
  createI18n,
  formatMessage,
  formatRichMessage,
  matchLocale,
  readErrorDetails,
} from "../src/core";
import { extractLeadingPathLocale, resolveRequestLocale } from "../src/server";
import { auditCatalogs, compareMessageCatalogs } from "../src/audit";

test("custom formats are isolated across direct plain and rich calls", () => {
  for (const currency of ["USD", "EUR", "USD"]) {
    const money = { style: "currency", currency } as const;
    const opts = { formats: { number: { money } } };
    const expected = new Intl.NumberFormat("en", money).format(10);
    expect(formatMessage("en", "{n, number, money}", { n: 10 }, opts)).toBe(expected);
    expect(formatRichMessage("en", "{n, number, money}", { n: 10 }, opts)).toBe(expected);
  }
});

test("clearCache and prime invalidate pending writes and preserve newer loads", async () => {
  const pending: Array<(tree: { v: string }) => void> = [];
  const i = createI18n({
    locales: ["en"],
    defaultLocale: "en",
    messages: { en: () => new Promise<{ v: string }>((resolve) => pending.push(resolve)) },
  });
  const first = i.load("en");
  await Promise.resolve();
  i.clearCache();
  const second = i.load("en");
  await Promise.resolve();
  pending[0]!({ v: "stale" });
  await first;
  expect(i.getCached("en", "default")).toBeUndefined();
  const third = i.load("en");
  await Promise.resolve();
  expect(pending).toHaveLength(2);
  i.prime("en", { default: { v: "prime" } });
  pending[1]!({ v: "late" });
  await Promise.all([second, third]);
  expect(i.getCached("en", "default")).toEqual({ v: "prime" });
});

test("configured lazy fallbacks load only requested namespaces and use source plurals", async () => {
  const calls: string[] = [];
  const i = createI18n({
    locales: ["en", "zh-TW", "zh-HK"],
    defaultLocale: "en",
    fallbackLocales: { "zh-HK": ["zh-TW"] },
    namespaces: {
      common: {
        en: async () =>
          ({ files: "{n, plural, one {# file} other {# files}}", title: "Title" }) as const,
        "zh-TW": async () => ({ title: "標題" }),
        "zh-HK": async () => ({}),
      },
      other: {
        en: () => {
          calls.push("other");
          return {};
        },
        "zh-TW": {},
        "zh-HK": {},
      },
    },
  });
  const payload = await i.load("zh-HK", ["common"]);
  const t = i.createTranslator("zh-HK", "common", payload.messages);
  expect(t("title")).toBe("標題");
  expect(t("files", { n: 1 })).toBe("1 file");
  expect(calls).toEqual([]);
});

test("strict URL prefix, flexible script and region negotiation", () => {
  for (const url of ["/en-guide", "/en-US/about"]) {
    const result = resolveRequestLocale(
      { url, headers: new Headers({ cookie: "locale=zh" }) },
      {
        locales: ["en", "zh"],
        defaultLocale: "en",
        extractPathLocale: extractLeadingPathLocale,
      },
    );
    expect(result.source).toBe("cookie");
    expect(result.vary).toBe("Cookie, Accept-Language");
  }
  expect(matchLocale("zh-TW", ["zh-Hans", "zh-Hant"])).toBe("zh-Hant");
  expect(matchLocale("zh_HK", ["zh-CN", "zh-TW"])).toBe("zh-TW");
  expect(matchLocale("zh-CN", ["zh-Hant", "zh-Hans"])).toBe("zh-Hans");
  expect(matchLocale("zh-Hant-TW", ["zh", "zh-TW"])).toBe("zh-TW");
});

test("error codes and values come from the same envelope", () => {
  expect(readErrorDetails({ code: "limit", values: { n: 3 }, data: { trace: 1 } })).toEqual({
    code: "limit",
    values: { n: 3 },
  });
});

test("both audits catch nested select typos while permitting local plural categories", async () => {
  const en = {
    title: "{n, plural, one {One} other {<b>{role, select, admin {Admin} other {Guest}}</b>}}",
  };
  const zh = { title: "{n, plural, other {<b>{role, select, adimn {管理员} other {访客}}</b>}}" };
  const i = createI18n({ locales: ["en", "zh"], defaultLocale: "en", messages: { en, zh } });
  const issues = compareMessageCatalogs(en, zh, "en", "zh");
  expect(issues.map((issue) => issue.kind)).toEqual([
    "missing_select_option",
    "extra_select_option",
  ]);
  expect((await auditCatalogs(i)).issues).toEqual(issues);
});

test("retry budget and load errors are shared by concurrent callers", async () => {
  let attempts = 0;
  const reports: string[] = [];
  const app = createI18n({
    locales: ["en"],
    defaultLocale: "en",
    loadRetries: 1,
    messages: {
      en: async () => {
        if (++attempts < 4) throw new Error("offline");
        return { title: "Ready" };
      },
    },
    onLoadError(error, info) {
      reports.push([error.message, info.locale, info.namespace, info.attempts].join("/"));
      throw new Error("reporter failed");
    },
  });
  const results = await Promise.allSettled([app.load("en"), app.load("en")]);
  expect(results.map((r) => r.status === "rejected" && r.reason.message)).toEqual([
    "offline",
    "offline",
  ]);
  expect(reports).toEqual(["offline/en/default/2"]);
  expect((await app.load("en")).messages.default).toEqual({ title: "Ready" });
  expect(attempts).toBe(4);
});

test("cached fallback policy keeps lazy catalogs opt-in", async () => {
  const app = createI18n({
    locales: ["en", "zh"],
    defaultLocale: "en",
    fallbackLoading: "cached",
    fallbackLocales: { zh: ["en"] },
    messages: { en: async () => ({ greeting: "Hi" }), zh: {} },
  });
  const payload = await app.load("zh");
  expect(app.getCached("en", "default")).toBeUndefined();
  expect(payload.fallbackMessages).toBeUndefined();
  const explicit = app.createTranslator("zh", "default", payload.messages, {
    default: { greeting: "Hello" },
  });
  expect(explicit("greeting")).toBe("Hello");
});
