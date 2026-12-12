import { createIntlFormatters, precompileMessage, formatMessage } from "@voidmix/intl/format";
import { pseudoLocalize } from "@voidmix/intl/testing";
import { httpLoader } from "@voidmix/intl/loader";
import { strict as assert } from "node:assert";
import { renderToString } from "react-dom/server";
import { createReactI18n, detectClientLocaleAsync } from "@voidmix/intl";
import { createI18n, defineLocale, defineMessages, translateErrorCode } from "@voidmix/intl/core";
import { assertCatalogsMatch } from "@voidmix/intl/audit";
import { resolveRequestLocaleHint } from "@voidmix/intl/server";

const en = defineMessages({ errors: { unknown: "Oops", limit: "Limit {n, number}" } });
const zh = defineLocale<typeof en>()({ errors: { unknown: "错误", limit: "上限 {n, number}" } });
const i18n = createI18n({
  locales: ["en", "zh"],
  defaultLocale: "en",
  messages: { en: () => Promise.resolve(en).then((messages) => messages), zh },
});

const locale = await detectClientLocaleAsync(i18n, {
  storageAdapter: {
    async read() {
      return "zh-TW";
    },
    async write() {},
  },
});
assert.equal(locale, "zh");
assert.equal(resolveRequestLocaleHint(new Headers({ cookie: "locale=zh" }), i18n), locale);
await assertCatalogsMatch(i18n);
const { I18nProvider, useTranslations } = createReactI18n(i18n);
function ErrorMessage() {
  const t = useTranslations("default", "errors");
  if (false) {
    // @ts-expect-error typo in scoped key
    translateErrorCode({}, t, { bad: "limt" });
    // @ts-expect-error required ICU parameter
    t("limit");
    // @ts-expect-error invalid loader result
    createI18n({ locales: ["en", "zh"], defaultLocale: "en", messages: { en, zh: () => 123 } });
    // @ts-expect-error invalid nested catalog
    createI18n({ locales: ["en"], defaultLocale: "en", namespaces: { common: { en: null } } });
    // @ts-expect-error extra nested key
    defineLocale<typeof en>()({ errors: { ...zh.errors, extra: "?" } });
    // @ts-expect-error missing nested key
    defineLocale<typeof en>()({ errors: { unknown: "?" } });
  }
  return <p>{translateErrorCode({ code: "quota", values: { n: 3 } }, t, { quota: "limit" })}</p>;
}
assert.equal(
  renderToString(
    <I18nProvider i18n={i18n} initialLocale={locale}>
      <ErrorMessage />
    </I18nProvider>,
  ),
  "<p>上限 3</p>",
);

assert.equal(await i18n.translate("zh", "default", "errors.limit", { n: 4 }), "上限 4");
const scoped = await i18n.getTranslator("en", "default", "errors");
assert.equal(scoped("limit", { n: 3 }), "Limit 3");
assert.equal(createIntlFormatters("en").percent(0.5), "50%");
assert.match(pseudoLocalize(en).errors.limit, /\{n, number\}/);
assert.equal(formatMessage("en", precompileMessage("en", "Hi {x}"), { x: "A" }), "Hi A");
const remote = createI18n({
  locales: ["en"],
  defaultLocale: "en",
  messages: {
    en: httpLoader("https://example.invalid/en", {
      fetch: async () => Response.json(en),
      validate: (tree) => {
        assert.deepEqual(tree, en);
        return en;
      },
    }),
  },
});
assert.equal(await remote.translate("en", "default", "errors.unknown"), "Oops");
if (false) {
  const view = (
    // @ts-expect-error invalid localized override
    <I18nProvider i18n={i18n} overrides={{ default: { errors: { missing: "No" } } }}>
      x
    </I18nProvider>
  );
  // @ts-expect-error missing argument
  await remote.translate("en", "default", "errors.limit");
}
