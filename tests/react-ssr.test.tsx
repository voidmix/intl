import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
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
      <p data-testid="tos">
        {t.rich("tos", {
          terms: (children) => <a href="/terms">{children}</a>,
          privacy: (children) => <a href="/privacy">{children}</a>,
        })}
      </p>
      <button type="button" data-testid="to-zh" onClick={() => void setLocale("zh")}>
        zh
      </button>
      <button type="button" data-testid="to-ar" onClick={() => void setLocale("ar")}>
        ar
      </button>
      <button type="button" data-testid="to-ru" onClick={() => void setLocale("ru")}>
        ru
      </button>
      <button type="button" data-testid="toggle-settings" onClick={() => setShowSettings((s) => !s)}>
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
  test("SSR renders isolated locales concurrently without cross-request leakage", async () => {
    const [enPayload, arPayload, ruPayload] = await Promise.all([
      i18n.load("en", ["common", "settings"]),
      i18n.load("ar", ["common", "settings"]),
      i18n.load("ru", ["common", "settings"]),
    ]);

    const enHtml = renderToString(
      <I18nProvider i18n={i18n} initialLocale="en" initialMessages={enPayload.messages}>
        <DemoPage showSettingsInitially />
      </I18nProvider>,
    );
    const arHtml = renderToString(
      <I18nProvider i18n={i18n} initialLocale="ar" initialMessages={arPayload.messages}>
        <DemoPage showSettingsInitially />
      </I18nProvider>,
    );
    const ruHtml = renderToString(
      <I18nProvider i18n={i18n} initialLocale="ru" initialMessages={ruPayload.messages}>
        <DemoPage showSettingsInitially />
      </I18nProvider>,
    );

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
    const oneHtml = renderToString(
      <nr.I18nProvider i18n={nestedRichI18n} initialLocale="en" initialMessages={nrPayload.messages}>
        <Summary count={1} />
      </nr.I18nProvider>,
    );
    const manyHtml = renderToString(
      <nr.I18nProvider i18n={nestedRichI18n} initialLocale="en" initialMessages={nrPayload.messages}>
        <Summary count={1200} />
      </nr.I18nProvider>,
    );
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
    const utcBillingHtml = renderToString(
      <I18nProvider
        i18n={i18n}
        initialLocale="en"
        initialMessages={enPayload.messages}
        timeZone="UTC"
      >
        <BillingView />
      </I18nProvider>,
    );
    const tokyoBillingHtml = renderToString(
      <I18nProvider
        i18n={i18n}
        initialLocale="en"
        initialMessages={enPayload.messages}
        timeZone="Asia/Tokyo"
      >
        <BillingView />
      </I18nProvider>,
    );
    expect(utcBillingHtml).toContain("Dec 31, 2026");
    expect(tokyoBillingHtml).toContain("Jan 1, 2027");
  });

  describe("client DOM switching, RTL sync, persistence, and lazy namespaces", () => {
    let win: Window;
    let container: HTMLDivElement;
    let root: Root;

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

    test("switches locales without reload, syncs html lang/dir + storage, and reloads active lazy namespaces", async () => {
      const initial = await i18n.load("en", ["common"]);
      const committed: AppLocale[] = [];

      await act(async () => {
        root.render(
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
      });

      expect(win.document.documentElement.lang).toBe("en");
      expect(win.document.documentElement.dir).toBe("ltr");
      expect(container.querySelector("h1")?.textContent).toBe("Welcome back, Zack!");

      // Mount lazy settings namespace while in English
      await act(async () => {
        (container.querySelector('[data-testid="toggle-settings"]') as HTMLButtonElement).click();
        await Bun.sleep(20);
      });
      expect(container.querySelector('[data-testid="settings"] h2')?.textContent).toBe(
        "Workspace Settings",
      );
      expect(container.querySelector('[data-testid="seats"]')?.textContent).toBe("2 active seats");

      // Switch to Arabic (RTL) -> BOTH common AND mounted settings reload automatically!
      await act(async () => {
        (container.querySelector('[data-testid="to-ar"]') as HTMLButtonElement).click();
        await Bun.sleep(30);
      });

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
      await act(async () => {
        (container.querySelector('[data-testid="to-ru"]') as HTMLButtonElement).click();
        await Bun.sleep(30);
      });
      expect(win.document.documentElement.lang).toBe("ru");
      expect(win.document.documentElement.dir).toBe("ltr");
      expect(container.querySelector('[data-testid="files"]')?.textContent).toBe(
        "Изменено 2 файла в kipivo",
      );
      expect(container.querySelector('[data-testid="seats"]')?.textContent).toBe(
        "2 активных места",
      );
    });

    test("NamespaceProvider primes route-loader messages and does not overwrite after locale switch", async () => {
      const [enCommon, enSettings] = await Promise.all([
        i18n.load("en", ["common"]),
        i18n.load("en", ["settings"]),
      ]);

      await act(async () => {
        root.render(
          <I18nProvider i18n={i18n} initialLocale="en" initialMessages={enCommon.messages}>
            <NamespaceProvider namespace="settings" locale="en" messages={enSettings.messages.settings}>
              <DemoPage showSettingsInitially />
            </NamespaceProvider>
          </I18nProvider>,
        );
      });

      expect(container.querySelector('[data-testid="settings"] h2')?.textContent).toBe(
        "Workspace Settings",
      );

      // Even though NamespaceProvider still holds old `locale="en"` prop, switching to zh must NOT regress it
      await act(async () => {
        (container.querySelector('[data-testid="to-zh"]') as HTMLButtonElement).click();
        await Bun.sleep(30);
      });
      expect(container.querySelector('[data-testid="settings"] h2')?.textContent).toBe("工作区设置");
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
        trigger = setLocale as (l: "slow" | "fast") => Promise<void>;
        return <span data-locale={locale}>{t("label")}</span>;
      }

      const initial = await raceI18n.load("en");
      await act(async () => {
        root.render(
          <r.I18nProvider i18n={raceI18n} initialLocale="en" initialMessages={initial.messages}>
            <RaceProbe />
          </r.I18nProvider>,
        );
      });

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

      await act(async () => {
        root.render(
          <I18nProvider i18n={i18n} initialLocale="en" initialMessages={enPayload.messages}>
            <DemoPage />
          </I18nProvider>,
        );
      });
      expect(container.querySelector("h1")?.textContent).toBe("Welcome back, Zack!");

      // Simulate TanStack Router navigating `/en/privacy` -> `/zh/privacy`
      await act(async () => {
        root.render(
          <I18nProvider i18n={i18n} initialLocale="zh" initialMessages={zhPayload.messages}>
            <DemoPage />
          </I18nProvider>,
        );
      });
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
      await act(async () => {
        root.render(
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
      });
      expect(renders).toBe(1);

      // Switching en -> zh must only re-render TextOnly ONCE (when zh commits), not twice for isLoading=true/false
      await act(async () => {
        await switchLocale("zh");
      });
      expect(container.querySelector('[data-testid="text"]')?.textContent).toBe("你好");
      expect(renders).toBe(2);

      // Cross-tab storage event switching back to en
      await act(async () => {
        win.dispatchEvent(
          new win.StorageEvent("storage", { key: "sync_locale", newValue: "en" }),
        );
        await Bun.sleep(20);
      });
      expect(container.querySelector('[data-testid="text"]')?.textContent).toBe("Hello");
    });

    test("uses custom storageAdapter and never rolls back locale when onLocaleChange rejects", async () => {
      const written: string[] = [];
      const initial = await i18n.load("en", ["common"]);
      await act(async () => {
        root.render(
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
      });

      await act(async () => {
        (container.querySelector('[data-testid="to-zh"]') as HTMLButtonElement).click();
        await Bun.sleep(30);
      });

      // Locale committed & persisted despite async onLocaleChange failure
      expect(written).toEqual(["zh"]);
      expect(container.querySelector("h1")?.textContent).toBe("欢迎回来，Zack！");
    });
  });
});
