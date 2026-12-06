import { describe, expect, test } from "bun:test";
import { createI18n, type LocaleMessages } from "../src/core";
import { createReactI18n } from "../src/react";
import { common as enCommon } from "../playground/messages/en/common";
import { settings as enSettings } from "../playground/messages/en/settings";

describe("compile-time ICU type safety (zero-compile)", () => {
  test("validates cross-locale keys and structure via satisfies", () => {
    const validLocale = {
      brand: "Kipivo",
      hero: {
        title: "Title {count}",
        subtitle: "Sub",
      },
      greeting: "Hi {name}",
      files: "{count, plural, other {# in {repo}}}",
      roleBadge: "{role, select, admin {A} member {M} other {G}}",
      rank: "#{place, number}",
      tos: "<terms>T</terms> <privacy>P</privacy>",
      literalBraces: "'{variable}' {env}",
      switchLanguage: "Lang",
      openSettings: "Open",
      closeSettings: "Close",
    } as const satisfies LocaleMessages<typeof enCommon>;

    expect(validLocale.brand).toBe("Kipivo");

    // Missing nested key must be caught by TypeScript
    const _missingKey = {
      brand: "Kipivo",
      // @ts-expect-error missing `subtitle` in `hero`
      hero: {
        title: "Title {count}",
      },
      greeting: "Hi {name}",
      files: "{count, plural, other {# in {repo}}}",
      roleBadge: "{role, select, admin {A} member {M} other {G}}",
      rank: "#{place, number}",
      tos: "<terms>T</terms> <privacy>P</privacy>",
      literalBraces: "'{variable}' {env}",
      switchLanguage: "Lang",
      openSettings: "Open",
      closeSettings: "Close",
    } as const satisfies LocaleMessages<typeof enCommon>;
    void _missingKey;

    // Extra typo key must be caught by TypeScript
    const _extraKey = {
      brand: "Kipivo",
      hero: {
        title: "Title {count}",
        subtitle: "Sub",
      },
      greeting: "Hi {name}",
      files: "{count, plural, other {# in {repo}}}",
      roleBadge: "{role, select, admin {A} member {M} other {G}}",
      rank: "#{place, number}",
      tos: "<terms>T</terms> <privacy>P</privacy>",
      literalBraces: "'{variable}' {env}",
      switchLanguage: "Lang",
      openSettings: "Open",
      closeSettings: "Close",
      // @ts-expect-error excess key not present in base catalog
      typoKey: "oops",
    } as const satisfies LocaleMessages<typeof enCommon>;
    void _extraKey;
  });

  test("infers exact ICU params (plural, select, selectordinal, number, date) and rich tags", async () => {
    const app = createI18n({
      locales: ["en", "zh"] as const,
      defaultLocale: "en",
      namespaces: {
        common: {
          en: enCommon,
          zh: async () => (await import("../playground/messages/zh/common")).common,
        },
        settings: {
          en: enSettings,
          zh: async () => (await import("../playground/messages/zh/settings")).settings,
        },
      },
    });

    const payload = await app.load("en");
    const t = app.createTranslator("en", "common", payload.messages);
    const ts = app.createTranslator("en", "settings", payload.messages);

    expect(t("brand")).toBe("Kipivo");
    expect(t("hero.title", { count: 5 })).toBe("Ship faster with 5 zero-compile languages");
    expect(t("files", { count: 1, repo: "kipivo" })).toBe("1 file changed in kipivo");
    expect(t("roleBadge", { role: "admin" })).toBe("Workspace Admin");
    expect(t("rank", { place: 3 })).toBe("Ranked 3rd overall");
    expect(t("literalBraces", { env: "prod" })).toBe("Use {variable} syntax in templates for prod.");
    expect(ts("billing.plan", { plan: "Pro", price: 29 })).toContain("$29.00");
    expect(ts("billing.renewsOn", { date: new Date(Date.UTC(2026, 0, 15)) })).toContain("2026");

    // Compile-time negative checks (guarded so they don't execute)
    if (false) {
      // @ts-expect-error unknown key
      t("nonExistent");
      // @ts-expect-error missing required param `{ name }`
      t("greeting");
      // @ts-expect-error wrong param name
      t("greeting", { user: "Zack" });
      // @ts-expect-error plural `count` must be number, not string
      t("files", { count: "2", repo: "kipivo" });
      // @ts-expect-error selectordinal `place` must be number, not string
      t("rank", { place: "1" });
      // @ts-expect-error currency `price` must be number, not string
      ts("billing.plan", { plan: "Pro", price: "29" });
      // @ts-expect-error date `date` must be Date | number, not string
      ts("billing.renewsOn", { date: "2026-01-15" });
      // @ts-expect-error `brand` takes no params
      t("brand", { extra: 1 });
    }

    const react = createReactI18n(app);
    if (false) {
      const rt = react.useTranslations("common");
      // Valid rich call
      rt.rich("tos", {
        terms: (c) => c,
        privacy: (c) => c,
      });
      // @ts-expect-error missing `privacy` tag renderer
      rt.rich("tos", {
        terms: (c) => c,
      });

      // Scoped prefix translator: `useTranslations("settings", "billing")`
      const tBilling = react.useTranslations("settings", "billing");
      tBilling("plan", { plan: "Pro", price: 29 });
      tBilling("seats", { count: 3 });
      // @ts-expect-error `title` is outside the `billing` subtree
      tBilling("title");
      // @ts-expect-error `price` must be number inside scoped `billing` translator
      tBilling("plan", { plan: "Pro", price: "29" });
    }
  });
});
