import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act, Suspense, useState, type ReactNode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { createI18n } from "../src/core";
import { createReactI18n } from "../src/react";
import {
  I18nProvider,
  NamespaceProvider,
  i18n,
  useI18n,
  useTranslations,
  type AppLocale,
} from "../playground/i18n";

function DemoPage({ showSettingsInitially = false }: { showSettingsInitially?: boolean }) {
  const { locale, dir, setLocale, t } = useI18n("common");
  const [showSettings, setShowSettings] = useState(showSettingsInitially);

  return (
    <div data-locale={locale} data-dir={dir}>
      <h1>{t("greeting", { name: "Zack" })}</h1>
      <p data-testid="files">{t("files", { count: 2, repo: "kipivo" })}</p>
      <p>
        {t.rich("tos", {
          terms: (children) => <a href="/terms">{children}</a>,
          privacy: (children) => <a href="/privacy">{children}</a>,
        })}
      </p>
      {(["zh", "ar", "ru"] as const).map((target) => (
        <button
          key={target}
          type="button"
          data-testid={`to-${target}`}
          onClick={() => void setLocale(target)}
        >
          {target}
        </button>
      ))}
      <button
        type="button"
        data-testid="toggle-settings"
        onClick={() => setShowSettings((s) => !s)}
      >
        settings
      </button>
      {showSettings && <LazySettings />}
    </div>
  );
}

function LazySettings() {
  const t = useTranslations("settings");
  return (
    <section data-testid="settings">
      <h2>{t("title")}</h2>
      <p data-testid="seats">{t("billing.seats", { count: 2 })}</p>
      <p data-testid="danger">
        {t.rich("dangerZone", { name: (c) => <strong>{c}</strong> }, { workspace: "prod" })}
      </p>
    </section>
  );
}

describe("React 19 SSR & interactive multi-language switching", () => {
  test("request and route overrides stay local across sibling trees and SSR requests", () => {
    const app = createI18n({
      locales: ["en"],
      defaultLocale: "en",
      messages: { en: async () => ({ title: "static" }) },
    });
    const r = createReactI18n(app);
    function Text() {
      return <p>{r.useTranslations()("title")}</p>;
    }
    for (const title of ["first", "second"]) {
      const html = renderToString(
        <r.I18nProvider i18n={app} initialMessages={{ default: { title: "root" } }}>
          <r.NamespaceProvider namespace="default" messages={{ title }}>
            <Text />
          </r.NamespaceProvider>
          <Text />
        </r.I18nProvider>,
      );
      expect(html).toBe(`<p>${title}</p><p>root</p>`);
      expect(app.getCached("en", "default")).toBeUndefined();
    }
  });

  test("hydrated rich fallbacks use source plurals with a cold client cache", async () => {
    const app = createI18n({
      locales: ["en", "zh"],
      defaultLocale: "en",
      fallbackLoading: "eager",
      messages: {
        en: async () => ({ files: "<b>{n, plural, one {# file} other {# files}}</b>" }) as const,
        zh: {},
      },
    });
    const payload = await app.load("zh");
    app.clearCache();
    const r = createReactI18n(app);
    function Text() {
      const t = r.useTranslations();
      return <p>{t.rich("files", { b: (chunks) => <b>{chunks}</b> }, { n: 1 })}</p>;
    }
    const html = renderToString(
      <r.I18nProvider
        i18n={app}
        initialLocale="zh"
        initialMessages={payload.messages}
        initialFallbackMessages={payload.fallbackMessages}
      >
        <Text />
      </r.I18nProvider>,
    );
    expect(html).toBe("<p><b>1 file</b></p>");
    expect(app.getCached("en", "default")).toBeUndefined();
  });

  test("SSR renders isolated locales concurrently without cross-request leakage", async () => {
    const [enPayload, arPayload, ruPayload] = await Promise.all([
      i18n.load("en", ["common", "settings"]),
      i18n.load("ar", ["common", "settings"]),
      i18n.load("ru", ["common", "settings"]),
    ]);
    function renderPage(payload: typeof enPayload, children: ReactNode, timeZone?: string) {
      return renderToString(
        <I18nProvider
          i18n={i18n}
          initialLocale={payload.locale}
          initialMessages={payload.messages}
          timeZone={timeZone}
        >
          {children}
        </I18nProvider>,
      );
    }
    const enHtml = renderPage(enPayload, <DemoPage showSettingsInitially />);
    const arHtml = renderPage(arPayload, <DemoPage showSettingsInitially />);
    const ruHtml = renderPage(ruPayload, <DemoPage showSettingsInitially />);

    expect(enHtml).toContain('data-locale="en" data-dir="ltr"');
    expect(enHtml).toContain("Welcome back, Zack!");
    expect(enHtml).toContain('<a href="/terms">Terms of Service</a>');
    expect(enHtml).toContain("Workspace Settings");

    expect(arHtml).toContain('data-locale="ar" data-dir="rtl"');
    expect(arHtml).toContain("مرحباً بعودتك يا Zack!");
    expect(arHtml).toContain("تم تعديل ملفين في kipivo");
    expect(arHtml).toContain("مقعدان نشطان");

    expect(ruHtml).toContain('data-locale="ru" data-dir="ltr"');
    expect(ruHtml).toContain("Изменено 2 файла в kipivo");
    expect(ruHtml).toContain("2 активных места");

    // Rich `<tag>` nested directly inside ICU plural branches!
    const nestedRichI18n = createI18n({
      locales: ["en"] as const,
      defaultLocale: "en",
      messages: {
        en: {
          summary:
            "{count, plural, one {Matched <strong>#</strong> file in <code>{repo}</code>} other {Matched <strong>#</strong> files in <code>{repo}</code>}}",
        } as const,
      },
    });
    const nr = createReactI18n(nestedRichI18n);
    const nrPayload = await nestedRichI18n.load("en");
    function Summary({ count }: { count: number }) {
      const t = nr.useTranslations();
      return (
        <p>
          {t.rich(
            "summary",
            {
              strong: (c) => <strong>{c}</strong>,
              code: (c) => <code>{c}</code>,
            },
            { count, repo: "kipivo" },
          )}
        </p>
      );
    }
    function renderSummary(count: number) {
      return renderToString(
        <nr.I18nProvider
          i18n={nestedRichI18n}
          initialLocale="en"
          initialMessages={nrPayload.messages}
        >
          <Summary count={count} />
        </nr.I18nProvider>,
      );
    }
    const oneHtml = renderSummary(1);
    const manyHtml = renderSummary(1200);
    expect(oneHtml).toBe("<p>Matched <strong>1</strong> file in <code>kipivo</code></p>");
    expect(manyHtml).toBe("<p>Matched <strong>1,200</strong> files in <code>kipivo</code></p>");

    // Provider-level timeZone override + scoped prefix `useTranslations("settings", "billing")`
    function BillingView() {
      const t = useTranslations("settings", "billing");
      return (
        <p>
          {t("plan", { plan: "Pro", price: 29 })} ·{" "}
          {t("renewsOn", { date: new Date("2026-12-31T23:30:00Z") })}
        </p>
      );
    }
    const utcBillingHtml = renderPage(enPayload, <BillingView />, "UTC");
    const tokyoBillingHtml = renderPage(enPayload, <BillingView />, "Asia/Tokyo");
    expect(utcBillingHtml).toContain("Dec 31, 2026");
    expect(tokyoBillingHtml).toContain("Jan 1, 2027");
  });

  describe("client DOM switching, RTL sync, persistence, and lazy namespaces", () => {
    let win: Window;
    let container: HTMLDivElement;
    let root: Root;

    async function render(element: ReactNode) {
      await act(async () => {
        root.render(element);
      });
    }

    async function click(id: string, delay = 30) {
      await act(async () => {
        container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click();
        await Bun.sleep(delay);
      });
    }

    beforeEach(() => {
      win = new Window({ url: "http://localhost/" });
      Object.assign(globalThis, {
        window: win,
        document: win.document,
        HTMLElement: win.HTMLElement,
        StorageEvent: win.StorageEvent,
        IS_REACT_ACT_ENVIRONMENT: true,
      });
      container = win.document.createElement("div") as unknown as HTMLDivElement;
      win.document.body.appendChild(container as never);
      root = createRoot(container);
      i18n.clearCache();
    });

    afterEach(async () => {
      await act(async () => {
        root.unmount();
      });
      await win.happyDOM.close();
    });

    test("cached fallback snapshots render identically on a warm server and a cold client", async () => {
      const options = {
        locales: ["en", "zh"],
        defaultLocale: "en",
        messages: {
          en: async () => ({ save: "Save" }),
          zh: async () => ({}),
        },
      } as const;
      const server = createI18n(options);
      const client = createI18n(options);
      await server.load("en");
      const payload = await server.load("zh");
      function tree(app: typeof server, include = true) {
        const r = createReactI18n(app);
        function View() {
          return <p>{r.useTranslations()("save")}</p>;
        }
        return (
          <r.I18nProvider
            i18n={app}
            initialLocale="zh"
            initialMessages={payload.messages}
            initialFallbackMessages={include ? payload.fallbackMessages : undefined}
          >
            <View />
          </r.I18nProvider>
        );
      }
      expect(renderToString(tree(server, false))).toBe(renderToString(tree(client, false)));
      await act(async () => root.unmount());
      container.innerHTML = renderToString(tree(server));
      const errors: unknown[] = [];
      await act(async () => {
        root = hydrateRoot(container, tree(client), { onRecoverableError: (e) => errors.push(e) });
      });
      expect(container.textContent).toBe("Save");
      expect(errors).toEqual([]);
      expect(client.getCached("en", "default")).toBeUndefined();
    });

    test("partial nested overrides shadow provider strings without replacing siblings", async () => {
      const app = createI18n({
        locales: ["en"],
        defaultLocale: "en",
        messages: { en: { nav: { home: "Home", next: "Next", back: "Back" } } },
      });
      const r = createReactI18n(app);
      function View() {
        const t = r.useTranslations("default", "nav");
        return <span>{[t("home"), t("next"), t("back")].join("/")}</span>;
      }
      await render(
        <r.I18nProvider
          i18n={app}
          overrides={{ default: { nav: { home: "Root", next: "Forward" } } }}
        >
          <r.NamespaceProvider namespace="default" overrides={{ nav: { home: "Route" } }}>
            <View />
          </r.NamespaceProvider>
          <View />
        </r.I18nProvider>,
      );
      expect(container.textContent).toBe("Route/Forward/BackRoot/Forward/Back");
      expect(await app.translate("en", "default", "nav.home")).toBe("Home");
    });

    test("namespace failures can retry and reload live without remounting", async () => {
      let count = 0;
      const app = createI18n({
        locales: ["en"],
        defaultLocale: "en",
        messages: {
          en: async () => {
            if (++count === 1) throw new Error("offline");
            return { value: String(count) };
          },
        },
      });
      const r = createReactI18n(app);
      let retry!: () => Promise<void>;
      function View() {
        const state = r.useI18n();
        retry = state.retry;
        return <p>{state.error?.message ?? (state.isLoading ? "Loading" : state.t("value"))}</p>;
      }
      await render(
        <r.I18nProvider i18n={app}>
          <View />
        </r.I18nProvider>,
      );
      expect(container.textContent).toBe("offline");
      await act(async () => {
        await retry();
      });
      expect(container.textContent).toBe("2");
      await act(async () => {
        await app.reload("en");
      });
      expect(container.textContent).toBe("3");
      await act(async () => {
        app.invalidate("en");
      });
      expect(container.textContent).toBe("4");
    });

    test("Suspense shares one lazy request and preserves the typed namespace", async () => {
      let calls = 0;
      let finish!: (tree: { title: string }) => void;
      const app = createI18n({
        locales: ["en"],
        defaultLocale: "en",
        messages: {
          en: () => {
            calls++;
            return new Promise<{ title: string }>((resolve) => (finish = resolve));
          },
        },
      });
      const r = createReactI18n(app);
      function View() {
        return <p>{r.useSuspenseTranslations()("title")}</p>;
      }
      await render(
        <r.I18nProvider i18n={app}>
          <Suspense fallback="Pending">
            <View />
            <View />
          </Suspense>
        </r.I18nProvider>,
      );
      expect(container.textContent).toBe("Pending");
      await act(async () => {
        finish({ title: "Done" });
      });
      expect(container.textContent).toBe("DoneDone");
      expect(calls).toBe(1);
    });

    test("route fallbacks hydrate with a cold cache without reloading the catalog", async () => {
      const app = createI18n({
        locales: ["en", "zh"],
        defaultLocale: "en",
        fallbackLoading: "eager",
        messages: {
          en: async () => ({ label: "{n, plural, one {# file} other {# files}}" }) as const,
          zh: async () => ({}),
        },
      });
      const r = createReactI18n(app);
      const payload = await app.load("zh");
      function Text() {
        const t = r.useTranslations();
        return <p>{t("label", { n: 1 })}</p>;
      }
      const content = (
        <r.I18nProvider i18n={app} initialLocale="zh">
          <r.NamespaceProvider
            namespace="default"
            locale="zh"
            messages={payload.messages.default}
            fallbackMessages={payload.fallbackMessages}
          >
            <Text />
          </r.NamespaceProvider>
        </r.I18nProvider>
      );
      await act(async () => root.unmount());
      container.innerHTML = renderToString(content);
      const original = container.firstChild;
      app.clearCache();
      const errors: unknown[] = [];
      await act(async () => {
        root = hydrateRoot(container, content, {
          onRecoverableError: (error) => errors.push(error),
        });
      });
      expect(container.textContent).toBe("1 file");
      expect(container.firstChild).toBe(original);
      expect(errors).toEqual([]);
      expect(app.getCached("en", "default")).toBeUndefined();
      expect(app.getCached("zh", "default")).toBeUndefined();
    });

    test("return to current language and preloaded URL both cancel a pending switch", async () => {
      for (const target of ["en", "ja"] as const) {
        let finish!: (value: { label: string }) => void;
        const writes: string[] = [];
        const app = createI18n({
          locales: ["en", "zh", "ja"],
          defaultLocale: "en",
          messages: {
            en: { label: "English" },
            ja: { label: "日本語" },
            zh: () =>
              new Promise<{ label: string }>((resolve) => {
                finish = resolve;
              }),
          },
        });
        const r = createReactI18n(app);
        let switchTo!: (locale: "en" | "zh") => Promise<void>;
        function View() {
          const { locale, isLoading, setLocale } = r.useLocale();
          switchTo = setLocale;
          return (
            <span>
              {locale}/{String(isLoading)}
            </span>
          );
        }
        const draw = (locale: "ja" | "en") =>
          render(
            <r.I18nProvider
              i18n={app}
              initialLocale={locale}
              initialMessages={{ default: { label: locale } }}
              storageAdapter={{
                write(value) {
                  writes.push(value);
                },
              }}
            >
              <View />
            </r.I18nProvider>,
          );
        await draw("en");
        let pending!: Promise<void>;
        await act(async () => {
          pending = switchTo("zh");
        });
        if (target === "en") await act(async () => switchTo("en"));
        else await draw("ja");
        expect(container.textContent).toBe(target + "/false");
        await act(async () => {
          finish({ label: "中文" });
          await pending;
        });
        expect(container.textContent).toBe(target + "/false");
        expect(writes).toEqual([]);
      }
    });

    test("lazy namespace updates do not rerender unrelated translators", async () => {
      const app = createI18n({
        locales: ["en"],
        defaultLocale: "en",
        namespaces: {
          common: { en: { title: "Ready" } },
          extra: { en: async () => ({ text: "Loaded" }) },
        },
      });
      const r = createReactI18n(app);
      let renders = 0;
      function Common() {
        renders++;
        return <p>{r.useTranslations("common")("title")}</p>;
      }
      function Extra() {
        return <p>{r.useTranslations("extra")("text")}</p>;
      }
      await render(
        <r.I18nProvider i18n={app}>
          <Common />
          <Extra />
        </r.I18nProvider>,
      );
      expect(container.textContent).toBe("ReadyLoaded");
      expect(renders).toBe(1);
    });

    test("an eager fallback is loaded for an inline primary without initial payload", async () => {
      const app = createI18n({
        locales: ["en", "zh"],
        defaultLocale: "en",
        fallbackLoading: "eager",
        messages: { en: async () => ({ greeting: "Hi" }), zh: {} },
      });
      const r = createReactI18n(app);
      function View() {
        const { isReady, t } = r.useI18n();
        return <p>{isReady ? t("greeting") : "Loading"}</p>;
      }
      await render(
        <r.I18nProvider i18n={app} initialLocale="zh">
          <View />
        </r.I18nProvider>,
      );
      expect(container.textContent).toBe("Hi");
    });

    test("failed background loads are reported, user failures reset loading, async storage is ordered", async () => {
      const errors: string[] = [];
      const app = createI18n({
        locales: ["en", "zh", "ja", "fr"],
        defaultLocale: "en",
        messages: {
          en: { hello: "Hello" },
          ja: { hello: "ようこそ" },
          zh: { hello: "你好" },
          fr: async () => {
            throw new Error("offline");
          },
        },
        onLoadError(error) {
          errors.push(error.message);
        },
      });
      const r = createReactI18n(app);
      let change!: (locale: "fr" | "zh" | "ja") => Promise<void>;
      const writes: string[] = [];
      function View() {
        const { t, isLoading, setLocale } = r.useI18n();
        change = setLocale;
        return <span>{isLoading ? "Loading" : t("hello")}</span>;
      }
      function draw(locale: "en" | "fr") {
        return render(
          <r.I18nProvider
            i18n={app}
            initialLocale={locale}
            storageAdapter={{
              async write(value) {
                writes.push(value);
                if (value === "zh") {
                  await Bun.sleep(5);
                  writes.push("failed");
                  throw new Error("denied");
                }
              },
            }}
          >
            <View />
          </r.I18nProvider>,
        );
      }
      await draw("en");
      await draw("fr");
      expect(container.textContent).toBe("Hello");
      await act(async () => {
        await expect(change("fr")).rejects.toThrow("offline");
      });
      expect(errors).toEqual(["offline", "offline"]);
      expect(container.textContent).toBe("Hello");
      let first!: Promise<void>;
      await act(async () => {
        first = change("zh");
      });
      await act(async () => {
        await Promise.all([first, change("ja")]);
      });
      expect(writes).toEqual(["zh", "failed", "ja"]);
      expect(container.textContent).toBe("ようこそ");
    });

    test("switches locales without reload, syncs html lang/dir + storage, and reloads active lazy namespaces", async () => {
      const initial = await i18n.load("en", ["common"]);
      const committed: AppLocale[] = [];

      await render(
        <I18nProvider
          i18n={i18n}
          initialLocale="en"
          initialMessages={initial.messages}
          storageKey="kipivo_locale"
          storage="both"
          onLocaleChange={(l) => committed.push(l)}
        >
          <DemoPage />
        </I18nProvider>,
      );

      expect(win.document.documentElement.lang).toBe("en");
      expect(win.document.documentElement.dir).toBe("ltr");
      expect(container.querySelector("h1")?.textContent).toBe("Welcome back, Zack!");

      // Mount lazy settings namespace while in English
      await click("toggle-settings", 20);
      expect(container.querySelector('[data-testid="settings"] h2')?.textContent).toBe(
        "Workspace Settings",
      );
      expect(container.querySelector('[data-testid="seats"]')?.textContent).toBe("2 active seats");

      // Switch to Arabic (RTL) -> BOTH common AND mounted settings reload automatically!
      await click("to-ar");

      expect(win.document.documentElement.lang).toBe("ar");
      expect(win.document.documentElement.dir).toBe("rtl");
      expect(win.localStorage.getItem("kipivo_locale")).toBe("ar");
      expect(win.document.cookie).toContain("kipivo_locale=ar");
      expect(committed).toEqual(["ar"]);
      expect(container.querySelector("h1")?.textContent).toBe("مرحباً بعودتك يا Zack!");
      expect(container.querySelector('[data-testid="settings"] h2')?.textContent).toBe(
        "إعدادات مساحة العمل",
      );
      expect(container.querySelector('[data-testid="seats"]')?.textContent).toBe("مقعدان نشطان");
      expect(container.querySelector('[data-testid="danger"] strong')?.textContent).toBe("prod");

      // Switch to Russian -> Slavic plural updates in both namespaces
      await click("to-ru");
      expect(win.document.documentElement.lang).toBe("ru");
      expect(win.document.documentElement.dir).toBe("ltr");
      expect(container.querySelector('[data-testid="files"]')?.textContent).toBe(
        "Изменено 2 файла в kipivo",
      );
      expect(container.querySelector('[data-testid="seats"]')?.textContent).toBe(
        "2 активных места",
      );
    });

    test("NamespaceProvider scopes route-loader messages and does not overwrite after locale switch", async () => {
      const [enCommon, enSettings] = await Promise.all([
        i18n.load("en", ["common"]),
        i18n.load("en", ["settings"]),
      ]);

      await render(
        <I18nProvider i18n={i18n} initialLocale="en" initialMessages={enCommon.messages}>
          <NamespaceProvider
            namespace="settings"
            locale="en"
            messages={enSettings.messages.settings}
          >
            <DemoPage showSettingsInitially />
          </NamespaceProvider>
        </I18nProvider>,
      );

      expect(container.querySelector('[data-testid="settings"] h2')?.textContent).toBe(
        "Workspace Settings",
      );

      // Even though NamespaceProvider still holds old `locale="en"` prop, switching to zh must NOT regress it
      await click("to-zh");
      expect(container.querySelector('[data-testid="settings"] h2')?.textContent).toBe(
        "工作区设置",
      );
      expect(container.querySelector('[data-testid="seats"]')?.textContent).toBe("2 个活跃席位");
    });

    test("prevents race conditions when rapid locale switches resolve out of order", async () => {
      const raceI18n = createI18n({
        locales: ["en", "slow", "fast"] as const,
        defaultLocale: "en",
        messages: {
          en: { label: "English" } as const,
          slow: async () => {
            await Bun.sleep(60);
            return { label: "Slow Locale" } as const;
          },
          fast: async () => {
            await Bun.sleep(5);
            return { label: "Fast Locale" } as const;
          },
        },
      });
      const r = createReactI18n(raceI18n);

      let trigger!: (locale: "slow" | "fast") => Promise<void>;
      function RaceProbe() {
        const { locale, setLocale, t } = r.useI18n();
        trigger = setLocale;
        return <span data-locale={locale}>{t("label")}</span>;
      }

      const initial = await raceI18n.load("en");
      await render(
        <r.I18nProvider i18n={raceI18n} initialLocale="en" initialMessages={initial.messages}>
          <RaceProbe />
        </r.I18nProvider>,
      );

      // Kick off slow switch, then immediately kick off fast switch
      await act(async () => {
        const pSlow = trigger("slow");
        const pFast = trigger("fast");
        await Promise.all([pSlow, pFast]);
      });

      // Fast (latest) must win even though slow finished AFTER fast!
      expect(container.querySelector("span")?.getAttribute("data-locale")).toBe("fast");
      expect(container.querySelector("span")?.textContent).toBe("Fast Locale");
    });

    test("reacts to URL/loader-driven initialLocale prop changes without remounting", async () => {
      const [enPayload, zhPayload] = await Promise.all([
        i18n.load("en", ["common"]),
        i18n.load("zh", ["common"]),
      ]);

      await render(
        <I18nProvider i18n={i18n} initialLocale="en" initialMessages={enPayload.messages}>
          <DemoPage />
        </I18nProvider>,
      );
      expect(container.querySelector("h1")?.textContent).toBe("Welcome back, Zack!");

      // Simulate TanStack Router navigating `/en/privacy` -> `/zh/privacy`
      await render(
        <I18nProvider i18n={i18n} initialLocale="zh" initialMessages={zhPayload.messages}>
          <DemoPage />
        </I18nProvider>,
      );
      expect(container.querySelector("h1")?.textContent).toBe("欢迎回来，Zack！");
      expect(win.document.documentElement.lang).toBe("zh");
    });

    test("avoids re-rendering useTranslations consumers while isLoading toggles and syncs across tabs", async () => {
      let renders = 0;
      const slowI18n = createI18n({
        locales: ["en", "zh"] as const,
        defaultLocale: "en",
        messages: {
          en: { hello: "Hello" } as const,
          zh: async () => {
            await Bun.sleep(25);
            return { hello: "你好" } as const;
          },
        },
      });
      const r = createReactI18n(slowI18n);

      let switchLocale!: (l: "en" | "zh") => Promise<void>;
      function TextOnly() {
        renders++;
        const t = r.useTranslations();
        return <p data-testid="text">{t("hello")}</p>;
      }
      function Controls() {
        const { setLocale } = r.useLocale();
        switchLocale = setLocale;
        return null;
      }

      const initial = await slowI18n.load("en");
      await render(
        <r.I18nProvider
          i18n={slowI18n}
          initialLocale="en"
          initialMessages={initial.messages}
          storageKey="sync_locale"
          storage="localStorage"
        >
          <TextOnly />
          <Controls />
        </r.I18nProvider>,
      );
      expect(renders).toBe(1);

      // Switching en -> zh must only re-render TextOnly ONCE (when zh commits), not twice for isLoading=true/false
      await act(async () => {
        await switchLocale("zh");
      });
      expect(container.querySelector('[data-testid="text"]')?.textContent).toBe("你好");
      expect(renders).toBe(2);

      // Cross-tab storage event switching back to en
      await act(async () => {
        win.dispatchEvent(new win.StorageEvent("storage", { key: "sync_locale", newValue: "en" }));
        await Bun.sleep(20);
      });
      expect(container.querySelector('[data-testid="text"]')?.textContent).toBe("Hello");
    });

    test("a storage event changes the active language without echoing or replaying stale writes", async () => {
      const initial = await i18n.load("en", ["common"]);
      await i18n.load("zh", ["common"]);
      const commits: AppLocale[] = [];
      await render(
        <I18nProvider
          i18n={i18n}
          initialLocale="en"
          initialMessages={initial.messages}
          storageKey="language"
          storage="both"
          onLocaleChange={(next) => commits.push(next)}
        >
          <DemoPage />
        </I18nProvider>,
      );
      async function receive(newValue: string, storageArea = win.localStorage) {
        await act(async () => {
          win.dispatchEvent(new win.StorageEvent("storage", {
            key: "language", newValue, storageArea,
          }));
        });
      }
      win.localStorage.setItem("language", "zh");
      await receive("zh");
      expect(win.document.documentElement.lang).toBe("zh");
      expect(win.document.cookie).toBe("");
      expect(commits).toEqual([]);

      await receive("en");
      win.sessionStorage.setItem("language", "en");
      await receive("en", win.sessionStorage);
      expect(win.document.documentElement.lang).toBe("zh");
      expect(win.localStorage.getItem("language")).toBe("zh");
      expect(commits).toEqual([]);
      await click("to-ar");
      expect(commits).toEqual(["ar"]);
    });

    test("cookie reconciliation is opt-in and follows hydration and history restores", async () => {
      const initial = await i18n.load("en", ["common"]);
      await Promise.all([i18n.load("zh", ["common"]), i18n.load("ar", ["common"])]);
      const commits: AppLocale[] = [];
      const show = (reconcileCookie: boolean) => render(
        <I18nProvider
          i18n={i18n}
          initialLocale="en"
          initialMessages={initial.messages}
          storage="cookie"
          storageKey="language"
          reconcileCookie={reconcileCookie}
          onLocaleChange={(next) => commits.push(next)}
        >
          <DemoPage />
        </I18nProvider>,
      );
      win.document.cookie = "language=zh";
      await show(false);
      expect(win.document.documentElement.lang).toBe("en");
      await show(true);
      expect(win.document.documentElement.lang).toBe("zh");

      win.document.cookie = "language=ar-EG";
      const restore = () => act(async () => {
        win.dispatchEvent(Object.assign(new win.Event("pageshow"), { persisted: true }));
      });
      await restore();
      expect(win.document.documentElement.lang).toBe("ar");
      expect(win.document.documentElement.dir).toBe("rtl");
      expect(win.document.cookie).toContain("language=ar-EG");
      expect(win.localStorage.getItem("language")).toBeNull();
      expect(commits).toEqual([]);
      await show(false);
      win.document.cookie = "language=en";
      await restore();
      expect(win.document.documentElement.lang).toBe("ar");
    });

    test("uses custom storageAdapter and never rolls back locale when onLocaleChange rejects", async () => {
      const written: string[] = [];
      const initial = await i18n.load("en", ["common"]);
      await render(
        <I18nProvider
          i18n={i18n}
          initialLocale="en"
          initialMessages={initial.messages}
          storageAdapter={{
            write(next) {
              written.push(next);
            },
          }}
          onLocaleChange={async () => {
            throw new Error("remote sync failed");
          }}
        >
          <DemoPage />
        </I18nProvider>,
      );

      await click("to-zh");

      // Locale committed & persisted despite async onLocaleChange failure
      expect(written).toEqual(["zh"]);
      expect(container.querySelector("h1")?.textContent).toBe("欢迎回来，Zack！");
    });
  });
});
