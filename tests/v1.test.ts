import { expect, test } from "bun:test";
import { createI18n, getDirection, type I18nEvent, type LoaderContext } from "../src/core";
import {
  createIntlFormatters,
  formatMessage,
  formatRichMessage,
  precompileMessage,
} from "../src/format";
import { pseudoLocalize } from "../src/testing";
import { httpLoader } from "../src/loader";
import { parseAcceptLanguage } from "../src/server";
import { auditCatalogs, compareMessageCatalogs } from "../src/audit";

test("weighted language ranges respect exclusions, invalid weights, case and script", () => {
  expect(parseAcceptLanguage("en-US;q=0, en;q=0.9, fr;q=0.8", ["en-US", "fr"])).toBe("fr");
  expect(parseAcceptLanguage("en;q=0, EN-gb;q=0.9", ["en-US", "en-GB"])).toBe("en-GB");
  expect(parseAcceptLanguage("en;q=0, *;q=0.5", ["en"])).toBeUndefined();
  for (const q of ["bad", "-1", "0.99xyz", "1.1", "0.9999", ""]) {
    expect(parseAcceptLanguage(`fr;q=${q},en;q=0.4`, ["fr", "en"])).toBe("en");
  }
  expect(parseAcceptLanguage("en, en-US;q=0.2, fr;q=0.8", ["en-US", "fr"])).toBe("fr");
  expect(parseAcceptLanguage("en, en-US;q=0.2, fr;q=0.8", ["en-US", "en-GB", "fr"])).toBe("en-GB");
  expect(getDirection("az-Arab")).toBe("rtl");
  expect(getDirection("ku-Latn")).toBe("ltr");
  expect(getDirection("ar-Latn")).toBe("ltr");
  expect(getDirection("ku-Latn", new Set(["ku-latn"]))).toBe("rtl");
});

test("typed translation shortcuts use eager source locale and emit metadata only", async () => {
  const app = createI18n({
    locales: ["en", "zh"],
    defaultLocale: "en",
    fallbackLoading: "eager",
    messages: { en: { nav: { hello: "Hi {name}", bad: "{bad" } }, zh: {} },
  });
  const events: I18nEvent[] = [];
  const stop = app.subscribe((e) => events.push(e));
  app.subscribe(() => {
    throw new Error("observer");
  });
  const t = await app.getTranslator("zh", "default", "nav");
  expect(t("hello", { name: "private" })).toBe("Hi private");
  expect(await app.translate("zh", "default", "nav.hello", { name: "private" })).toBe("Hi private");
  expect(t("bad")).toBe("{bad");
  // @ts-expect-error deliberate missing key
  expect(t("other")).toBe("nav.other");
  stop();
  const before = events.length;
  t("hello", { name: "again" });
  expect(events).toHaveLength(before);
  expect(JSON.stringify(events)).not.toContain("private");
  expect(events.map((e) => e.type)).toEqual(
    expect.arrayContaining(["fallbackUsed", "cacheHit", "formatError", "missingKey"]),
  );
  if (false) {
    // @ts-expect-error validate ICU args
    await app.translate("zh", "default", "nav.hello");
    // @ts-expect-error scope mismatch
    t("nav.hello", { name: "world" });
    // @ts-expect-error invalid namespace
    await app.getTranslator("en", "missing");
  }
});

test("precise invalidation, LRU capacity and failed refresh preserve other catalogs", async () => {
  let calls = 0;
  const app = createI18n({
    locales: ["en"],
    defaultLocale: "en",
    cache: { maxEntries: 2 },
    namespaces: {
      a: {
        en: async () => {
          if (++calls === 2) throw new Error("offline");
          return { v: String(calls) };
        },
      },
      b: { en: async () => ({ v: "B" }) },
      c: { en: async () => ({ v: "C" }) },
    },
  });
  await app.load("en", ["a", "b"]);
  await expect(app.reload("en", ["a"])).rejects.toThrow("offline");
  expect(app.getCached("en", "a")).toEqual({ v: "1" });
  await app.load("en", ["c"]);
  expect(app.getCached("en", "b")).toBeUndefined();
  app.invalidate("en", ["a"]);
  expect(app.getCached("en", "a")).toBeUndefined();
  expect(app.getCached("en", "c")).toEqual({ v: "C" });
  expect(await app.translate("en", "a", "v")).toBe("3");
});

test("SWR returns stale data immediately, deduplicates refresh, and emits success", async () => {
  let calls = 0;
  let finish!: (value: { v: string }) => void;
  const app = createI18n({
    locales: ["en"],
    defaultLocale: "en",
    cache: { ttl: 0, staleWhileRevalidate: true },
    messages: {
      en: () => (++calls === 1 ? { v: "old" } : new Promise<{ v: string }>((r) => (finish = r))),
    },
  });
  await app.load("en");
  const loaded = new Promise<void>((resolve) =>
    app.subscribe((e) => {
      if (e.type === "loadSuccess") resolve();
    }),
  );
  const values = await Promise.all([app.load("en"), app.load("en")]);
  expect(values.map((p) => p.messages.default)).toEqual([{ v: "old" }, { v: "old" }]);
  expect(calls).toBe(2);
  finish({ v: "new" });
  await loaded;
  expect(app.getCached("en", "default")).toEqual({ v: "new" });
});

test("aborting one caller preserves other consumers, invalidation cancels loader signal", async () => {
  const controller = new AbortController();
  const requests: { signal: AbortSignal; resolve: (v: { v: string }) => void }[] = [];
  const app = createI18n({
    locales: ["en"],
    defaultLocale: "en",
    messages: {
      en: ({ signal }: LoaderContext) =>
        new Promise<{ v: string }>((resolve) => requests.push({ signal, resolve })),
    },
  });
  const a = app.load("en", undefined, { signal: controller.signal });
  const b = app.load("en");
  controller.abort(new Error("cancel"));
  await expect(a).rejects.toThrow("cancel");
  expect(requests[0]!.signal.aborted).toBe(false);
  app.invalidate("en");
  expect(requests[0]!.signal.aborted).toBe(true);
  const c = app.reload("en");
  await Promise.resolve();
  requests[1]!.resolve({ v: "fresh" });
  await c;
  requests[0]!.resolve({ v: "old" });
  await b;
  expect(app.getCached("en", "default")).toEqual({ v: "fresh" });
});

test("HTTP loader honors deadlines, delayed retries and validation before caching", async () => {
  const attempts: number[] = [];
  const urls: string[] = [];
  const loader = httpLoader(({ locale, namespace }) => `/${locale}/${namespace}.json`, {
    fetch: async (url, init) => {
      urls.push(String(url));
      expect(init.signal).toBeDefined();
      if (urls.length === 1) return new Promise<Response>(() => {});
      if (urls.length === 2) return new Response("offline", { status: 503 });
      return Response.json({ nav: { label: 42 } });
    },
  });
  const app = createI18n({
    locales: ["zh"],
    defaultLocale: "zh",
    messages: { zh: loader },
    loadTimeout: 20,
    loadRetries: 2,
    retryDelay: (n) => {
      attempts.push(n);
      return 1;
    },
  });
  await expect(app.load("zh")).rejects.toThrow("nav.label");
  expect(app.getCached("zh", "default")).toBeUndefined();
  expect(attempts).toEqual([1, 2]);
  expect(urls).toEqual(Array(3).fill("/zh/default.json"));
});

test("audit flags collisions, empty entries, exact plural values and ordinal changes", async () => {
  const en = {
    nav: { home: "hello" },
    n: "{n, plural, =0 {empty} other {#}}",
    brand: "Brand",
    blank: "x",
  };
  const zh = {
    "nav.home": "hi",
    nav: { home: "首页" },
    n: "{n, selectordinal, other {#}}",
    brand: "Brand",
    blank: " ",
  };
  const issues = compareMessageCatalogs(en, zh, "en", "zh");
  expect(issues.map((x) => x.kind)).toEqual(
    expect.arrayContaining([
      "key_collision",
      "missing_plural_value",
      "param_type_mismatch",
      "empty_message",
    ]),
  );
  const app = createI18n({ locales: ["en", "zh"], defaultLocale: "en", messages: { en, zh } });
  const report = await auditCatalogs(app, { concurrency: 1 });
  expect(report.issues).toEqual(issues);
  expect(report.coverage[1]).toMatchObject({ empty: 1, unchanged: 1, translated: 2, total: 4 });
  expect(
    (await auditCatalogs(app, { ignoreUntranslated: (_, __, key) => key === "brand" })).warnings,
  ).toEqual([]);
});

test("pseudo-locales preserve nested ICU arguments, literals, selectors and tags", () => {
  const en = {
    nested: {
      msg: "<b>{role, select, admin {Hello {user}} other {{n, plural, one {# file} other {# files}}}}</b>",
    },
  };
  expect(pseudoLocalize({ text: "A<br/> B" }).text).toContain("<br/>");
  const pseudo = pseudoLocalize(en, { rtl: true });
  expect(compareMessageCatalogs(en, pseudo, "en", "en")).toEqual([]);
  expect(pseudo.nested.msg).toContain("{user}");
  expect(pseudo.nested.msg).toContain("~");
  expect(pseudo.nested.msg).toStartWith("\u202e");
  expect(pseudo.nested.msg).not.toContain("Hello");
  expect(pseudoLocalize(en, { brackets: false, accents: false, expansion: 0 })).toEqual(en);
});

test("range and parts formatting, explicit relative clock, display names and durations", () => {
  const f = createIntlFormatters("en-US", "UTC");
  expect(f.currency(10, "USD")).toBe("$10.00");
  expect(f.compact(1200)).toBe("1.2K");
  expect(f.percent(0.51)).toBe("51%");
  expect(f.unit(12, "kilometer")).toContain("12");
  expect(f.dateRange(0, 86400000)).toContain("1970");
  expect(f.numberRange(1, 3)).toContain("3");
  expect(f.relative(120000, { now: 0 })).toBe("in 2 minutes");
  expect(f.duration({ hours: 2, minutes: 5 })).toContain("2");
  expect(f.displayName("JP", "region")).toBe("Japan");
  expect(f.plural(1)).toBe("one");
  expect(
    f
      .dateToParts(0)
      .map((p) => p.value)
      .join(""),
  ).toBe(f.date(0));
  expect(
    f
      .numberToParts(1200)
      .map((p) => p.value)
      .join(""),
  ).toBe(f.number(1200));
  const ast = JSON.parse(JSON.stringify(precompileMessage("en", "Welcome {name}")));
  expect(formatMessage("en", ast, { name: "Zack" })).toBe("Welcome Zack");
  expect(() => formatMessage("zh", ast)).toThrow("mismatch");
  expect(
    formatRichMessage("en", precompileMessage("en", "<b>Hi</b>", true), {
      b: (chunks) => chunks.join(""),
    }),
  ).toBe("Hi");
});

test("HTTP offline data is revalidated and never masks HTTP or schema errors", async () => {
  let mode = "live";
  const data = new Map<string, string>();
  const app = createI18n({
    locales: ["en"],
    defaultLocale: "en",
    messages: {
      en: httpLoader("/lang", {
        offline: {
          key: ({ locale, namespace }) => locale + "/" + namespace,
          getItem: (key) => data.get(key) ?? null,
          setItem: (key, value) => data.set(key, value),
        },
        fetch: async () => {
          if (mode === "offline") throw new Error("offline");
          if (mode === "forbidden") return new Response("no", { status: 403 });
          return Response.json({ x: "Hello" });
        },
      }),
    },
  });
  await app.load("en");
  app.clearCache();
  mode = "offline";
  expect((await app.load("en")).messages.default).toEqual({ x: "Hello" });
  mode = "forbidden";
  await expect(app.reload("en")).rejects.toThrow("403");
  data.set("en/default", '{"x":5}');
  mode = "offline";
  await expect(app.reload("en")).rejects.toThrow("offline");
});

test("audit limits simultaneous locales and preserves configured order", async () => {
  let live = 0,
    max = 0;
  const loader = async () => {
    max = Math.max(max, ++live);
    await Bun.sleep(2);
    live--;
    return { title: "title" };
  };
  const app = createI18n({
    locales: ["en", "fr", "de", "it", "es"],
    defaultLocale: "en",
    messages: {
      en: loader,
      fr: loader,
      de: loader,
      it: loader,
      es: loader,
    },
  });
  const report = await auditCatalogs(app, { concurrency: 2 });
  expect(max).toBe(2);
  expect(report.coverage.map((c) => c.locale)).toEqual([...app.locales]);
});
