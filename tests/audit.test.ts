import { describe, expect, test } from "bun:test";
import { assertCatalogsMatch, assertMessageCatalogParity, auditCatalogs } from "../src/audit";
import { createI18n } from "../src/core";
import { i18n as playgroundI18n } from "../playground/i18n";

describe("ICU AST catalog parity audit (CI helper)", () => {
  test("assertMessageCatalogParity compares two plain catalog objects directly", () => {
    const en = { greeting: "Hi {name}", nested: { count: "{n, plural, one {#} other {#}}" } };
    const zh = { greeting: "你好 {name}", nested: { count: "{n, number}" } };
    expect(() => assertMessageCatalogParity(en, zh, "en", "zh")).not.toThrow();

    const brokenZh = { greeting: "你好 {user}", nested: { count: "{n, date}" } };
    expect(() => assertMessageCatalogParity(en, brokenZh, "en", "zh")).toThrow(
      /message catalog mismatch/,
    );
  });
  test("passes on the real 5-language x 2-namespace ICU playground catalogs", async () => {
    const report = await assertCatalogsMatch(playgroundI18n);
    expect(report.ok).toBe(true);
    expect(report.checkedLocales).toEqual(["en", "zh", "ja", "ru", "ar"]);
    expect(report.checkedNamespaces).toEqual(["common", "settings"]);
    expect(report.totalKeys).toBe(17);
    expect(report.issues).toEqual([]);
  });

  test("detects invalid ICU, missing/extra keys, param typos, param type mismatches, and tag typos", async () => {
    const broken = createI18n({
      locales: ["en", "zh"] as const,
      defaultLocale: "en",
      messages: {
        en: {
          greeting: "Hello, {name}!",
          renews: "Renews on {date, date, medium}",
          tos: "Read <terms>Terms</terms> and <privacy>Privacy</privacy>.",
          kept: "Only in en",
          syntaxCheck: "Valid {ok}",
        } as const,
        zh: {
          // Param typo: {user} instead of {name}
          greeting: "你好，{user}！",
          // Param type mismatch: number instead of date
          renews: "续费 {date, number}",
          // Missing <privacy>, extra <policy>
          tos: "阅读<terms>条款</terms>与<policy>政策</policy>",
          // Broken ICU syntax (unclosed brace)
          syntaxCheck: "损坏的 {ok",
          // Extra key not in base
          extraOops: "多余",
        } as never,
      },
    });

    const report = await auditCatalogs(broken);
    expect(report.ok).toBe(false);

    const kinds = new Set(report.issues.map((i) => i.kind));
    expect(kinds.has("missing_param")).toBe(true);
    expect(kinds.has("extra_param")).toBe(true);
    expect(kinds.has("param_type_mismatch")).toBe(true);
    expect(kinds.has("missing_tag")).toBe(true);
    expect(kinds.has("extra_tag")).toBe(true);
    expect(kinds.has("invalid_icu")).toBe(true);
    expect(kinds.has("missing_key")).toBe(true);
    expect(kinds.has("extra_key")).toBe(true);

    await expect(assertCatalogsMatch(broken)).rejects.toThrow(/catalog parity check failed/);
  });
});
