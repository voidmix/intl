# @voidmix/intl

Zero-compile, ICU MessageFormat powered, type-safe, lazy-loaded i18n for **React**, **TanStack Start / Router**, **Tauri Desktop**, and **React Native / Expo**.

- **Zero compile step** — plain TypeScript `as const` dictionaries, no codegen, no `generated/` folder, instant Go-to-Definition and Find All References.
- **Full ICU MessageFormat** — powered by FormatJS `intl-messageformat` (`plural`, `select`, `selectordinal`, `#` localized numbers, `number` / currency / percent skeletons, `date` / `time`, custom named `formats`, and rich `<tag>` elements — even nested inside `plural`/`select`), with a fast path for static strings (including normal English contractions), true LRU caching, `timeZone` pinning for SSR hydration safety, and graceful `onError` fallback.
- **Compile-time ICU type inference** — powered by `@schummar/icu-type-parser` (0 runtime bytes): `{count, plural, ...}` requires `number`, `{role, select, admin {...} member {...} other {...}}` autocompletes `"admin" | "member"`, `{date, date}` requires `Date | number`, `useTranslations("settings", "billing")` supports typed nested key scoping, and `t.rich` checks `<tag>` renderer keys.
- **ICU AST CI audit** — `@voidmix/intl/audit` parses every catalog's real ICU AST to catch syntax errors, missing/extra keys, `{param}` typos, argument type mismatches (`date` vs `number`), `select` option typos, and `<tag>` mismatches in one test.
- **Per-locale & per-namespace code splitting** — each `(locale, namespace)` splits into its own lazy chunk. Load only requested catalogs, with optional eager fallbacks.
- **SSR + CDN cache isolation** — `@voidmix/intl/server` resolves URL-prefixed public routes with `vary: null` (CDN-cacheable) and dynamic routes via Cookie → `Accept-Language` → default with `Vary: Cookie, Accept-Language`, plus SEO `hreflang` link generation and automatic RTL (`dir="rtl"`).

Upgrading from 0.3.x? Read the [1.0 migration guide](./MIGRATION.md) before deploying.

## Install

```bash
bun add @voidmix/intl
# or
npm install @voidmix/intl
```

## Entrypoints

| Import | Environment | What's inside |
|---|---|---|
| `@voidmix/intl` | React (Web / Desktop / Mobile) | `I18nProvider`, `I18nNamespaceProvider`, `createReactI18n` (returns a typed `NamespaceProvider`), `detectClientLocale`, `detectClientLocaleAsync`, `renderMarkup`, pluggable `LocaleStorageAdapter`, plus core & server helpers |
| `@voidmix/intl/core` | Platform-agnostic (Zero React, Zero DOM) | `createI18n`, `defineMessages`, `defineLocale`, `formatMessage`, `formatRichMessage`, `createIntlFormatters`, `readErrorDetails`, `translateErrorCode`, `translateKnownErrorCode`, `parseMarkup`, `stripMarkup`, TS types |
| `@voidmix/intl/server` | Server / Edge / Workers (Zero React, Zero DOM) | `resolveRequestLocale`, `resolveRequestLocaleHint`, `parseAcceptLanguage`, `parseLocaleCookie`, `serializeLocaleCookie`, `stripLocaleFromPathname`, `localizePathname`, `getAlternateLinks`, `getHtmlLocaleProps` |
| `@voidmix/intl/audit` | Tests / CI | `auditCatalogs`, `assertCatalogsMatch`, `compareMessageCatalogs`, `assertMessageCatalogParity` (ICU AST validation for syntax, keys, arg names/types, and rich tags) |
| `@voidmix/intl/format` | Standalone | Native Intl formatters, ICU formatting and optional AST precompilation |
| `@voidmix/intl/loader` | HTTP / CDN | `httpLoader`, `assertMessageTree` |
| `@voidmix/intl/testing` | UI testing | `pseudoLocalize` |

## Quick start with a single namespace

```ts
import { createI18n, defineLocale, defineMessages, translateErrorCode } from "@voidmix/intl/core";

const en = defineMessages({
  hello: "Hello {name}",
  errors: { unknown: "Something went wrong", limit: "Limit {n, number}" },
});
const zh = defineLocale<typeof en>()({
  hello: "你好，{name}",
  errors: { unknown: "操作失败", limit: "上限 {n, number}" },
});
const i18n = createI18n({ locales: ["en", "zh"], defaultLocale: "en", messages: { en, zh } });
const t = await i18n.getTranslator("zh", "default");
t("hello", { name: "Alex" });

await i18n.translate("zh", "default", "hello", { name: "Alex" });
const errors = await i18n.getTranslator("zh", "default", "errors");
translateErrorCode({ code: "quota", values: { n: 5 } }, errors, { quota: "limit" });
```

The helpers preserve literal types. Plain objects with `as const` still work. Error mappings accept keys from the scoped translator. Supply a fourth argument for the fallback key if your catalog has no `unknown` key. Runtime error values still require application-level validation for the selected message.

## 1. Define ICU Messages (Zero Compile)

```ts
// messages/en/common.ts
export const common = {
  greeting: "Welcome back, {name}!",
  files:
    "{count, plural, =0 {No files changed in {repo}} one {# file changed in {repo}} other {# files changed in {repo}}}",
  roleBadge: "{role, select, admin {Workspace Admin} member {Team Member} other {Guest}}",
  rank: "Ranked {place, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} overall",
  price: "Current plan: {plan} ({amount, number, ::currency/USD}/mo)",
  tos: "Agree to <terms>Terms</terms> and <privacy>Privacy</privacy>.",
} as const;
```

```ts
// messages/zh/common.ts
import type { LocaleMessages } from "@voidmix/intl/core";
import type { common as enCommon } from "../en/common";

export const common = {
  greeting: "欢迎回来，{name}！",
  files: "{count, plural, =0 {{repo} 中没有文件变更} other {{repo} 中有 # 个文件变更}}",
  roleBadge: "{role, select, admin {工作区管理员} member {团队成员} other {访客}}",
  rank: "综合排名第 {place, number} 位",
  price: "当前方案：{plan}（{amount, number, ::currency/USD}/月）",
  tos: "同意<terms>服务条款</terms>与<privacy>隐私政策</privacy>。",
} as const satisfies LocaleMessages<typeof enCommon>;
```

## 2. Create an Instance (Lazy Per-Locale & Per-Namespace)

```ts
// i18n.ts
import { createI18n, createReactI18n } from "@voidmix/intl";

export const i18n = createI18n({
  locales: ["en", "zh", "ja", "ru", "ar"] as const,
  defaultLocale: "en",
  namespaces: {
    common: {
      en: () => import("./messages/en/common").then((m) => m.common),
      zh: () => import("./messages/zh/common").then((m) => m.common),
      ja: () => import("./messages/ja/common").then((m) => m.common),
      ru: () => import("./messages/ru/common").then((m) => m.common),
      ar: () => import("./messages/ar/common").then((m) => m.common),
    },
    settings: {
      en: () => import("./messages/en/settings").then((m) => m.settings),
      zh: () => import("./messages/zh/settings").then((m) => m.settings),
      ja: () => import("./messages/ja/settings").then((m) => m.settings),
      ru: () => import("./messages/ru/settings").then((m) => m.settings),
      ar: () => import("./messages/ar/settings").then((m) => m.settings),
    },
  },
});

export const { I18nProvider, NamespaceProvider, useLocale, useTranslations, useI18n } =
  createReactI18n(i18n);
```

## 3. TanStack Start SSR + CDN Cache Isolation

```ts
// locale.ts
import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { extractLeadingPathLocale, resolveRequestLocale } from "@voidmix/intl/server";
import { i18n } from "./i18n";

export const loadRequestLocale = createServerFn().handler(async () => {
  const resolved = resolveRequestLocale(getRequest(), {
    locales: i18n.locales,
    defaultLocale: i18n.defaultLocale,
    storageKey: "app_locale",
    extractPathLocale: extractLeadingPathLocale,
  });
  if (resolved.vary) {
    setResponseHeader("Vary", resolved.vary);
  }
  return i18n.load(resolved.locale, ["common"]);
});
```

## 4. One-Line CI ICU AST Audit

```ts
import { test } from "bun:test";
import { assertCatalogsMatch } from "@voidmix/intl/audit";
import { i18n } from "./i18n";

test("all locale catalogs have valid ICU syntax and matching keys, args, and tags", async () => {
  await assertCatalogsMatch(i18n);
});
```

## 5. Loading and hydration

- `load(locale, namespaces)` loads the requested namespaces. For locales with an explicit `fallbackLocales` entry, it also loads that chain and the default language in parallel. Set `fallbackLoading: "cached"` for the previous cache-only behavior, or `"eager"` to load the default fallback for every language. Without a configured chain, the default remains cache-only.
- `t.resolve(key)` returns the source locale and template. Plain and rich translations use that locale's ICU rules. `t.raw(key)` still returns just the template.
- Set `loadRetries: 1` for one additional loader attempt. The default is zero. Concurrent calls share attempts. `onLoadError(error, { locale, namespace, attempts })` runs after the final failure. Explicit `load` and `setLocale` calls reject on failure, so catch them in event handlers. Background preloads and automatic namespace loads report failures without an unhandled rejection.
- The URL extractor must return a configured locale, matched case-insensitively. For example, `/en-US/about` will negotiate via cookie and headers if only `en` is configured. Cookie and header matching still supports regional variants.
- Malformed saved tags such as `en-US%` are ignored. Explicitly configured custom identifiers still match. In `Accept-Language`, a weighted wildcard can select a language outside the explicitly weighted ranges. A bare wildcard leaves the choice to the application default.
- The audit now checks named `select` branches. Plural categories may vary by language.

For SSR, pass the loader payload to React. Each provider keeps its overrides local. Shared loaders should return application-wide catalogs. Use request-local providers or separate instances for tenant-specific content. Use `prime` only to explicitly populate the instance cache.

```tsx
<I18nProvider
  i18n={i18n}
  initialLocale={payload.locale}
  initialMessages={payload.messages}
  initialFallbackMessages={payload.fallbackMessages}
>
  <NamespaceProvider
    namespace="settings"
    locale={route.locale}
    messages={route.messages.settings}
    fallbackMessages={route.fallbackMessages}
  >
    <Settings />
  </NamespaceProvider>
</I18nProvider>
```

### Keeping browser tabs in sync

For a cookie-based SSR page, render the request locale first and enable `reconcileCookie` to catch a cookie change made while JavaScript was loading or while the page was in the back-forward cache. This option defaults to `false`. Leave it disabled for URL-selected languages. It applies to `storage="cookie"` and `storage="both"` with browser persistence.

```tsx
<I18nProvider i18n={i18n} initialLocale={requestLocale} storage="both" reconcileCookie>
  <Account />
</I18nProvider>
```

With `storage="both"` or `storage="localStorage"`, the provider listens for the latest local storage value across tabs. Pass `syncTabs={false}` to opt out. An incoming change updates the view without writing back or invoking `onLocaleChange`. Only a local selection triggers that callback.

### Custom storage

Use `detectClientLocaleAsync` for asynchronous storage such as React Native AsyncStorage. Pass the same adapter to `I18nProvider`. Writes run in commit order. Synchronous adapters also work with `detectClientLocale`.

```ts
const storageAdapter = {
  read: () => AsyncStorage.getItem("locale"),
  write: (locale: string) => AsyncStorage.setItem("locale", locale),
};
const initialLocale = await detectClientLocaleAsync(i18n, { storageAdapter });
```

## 6. Runtime tools

### Loading and refreshing remote translations

```ts
import { createI18n } from "@voidmix/intl/core";
import { httpLoader } from "@voidmix/intl/loader";

const app = createI18n({
  locales: ["en", "zh"],
  defaultLocale: "en",
  messages: {
    en: { hello: "Hello {name}" },
    zh: httpLoader(({ locale, namespace }) => `/locales/${locale}/${namespace}.json`),
  },
  cache: { ttl: 300_000, maxEntries: 64, staleWhileRevalidate: true },
  loadTimeout: 8_000,
  loadRetries: 2,
  retryDelay: attempt => 250 * 2 ** (attempt - 1),
});

const stop = app.subscribe(event => {
  if (event.type === "loadSuccess") console.log(event.namespace, event.durationMs);
  if (event.type === "fallbackUsed") console.log(event.key, event.sourceLocale);
});
await app.reload("zh", ["default"]);
app.invalidate("zh", ["default"]);
stop();
```

- `ttl` and `loadTimeout` are milliseconds. Expiry is checked on access. Stale-while-revalidate returns cached data immediately and shares the refresh. A failed refresh preserves the previous catalog. `getCached` can return stale data. `isLoaded` checks freshness including eager fallbacks.
- `reload(locale, namespaces?)` refreshes the requested primary catalogs. Fallbacks use their normal cache policy. `invalidate(locale, namespaces?)` removes selected entries. Omitting the list targets every namespace of that locale. `cache.maxEntries` bounds lazy and primed catalogs via LRU.
- Loaders receive `{ locale, namespace, signal, attempt }`. Forward the signal to fetch. A timeout applies per attempt. `load(locale, namespaces, { signal })` lets a caller stop waiting without cancelling other callers. Invalidation, replacement and cache clearing signal the underlying request and prevent obsolete writes.
- `httpLoader` accepts `fetch`, `init` and a synchronous `validate(tree)` hook. It checks the HTTP status and JSON tree shape first. A typed validator can supply a default catalog schema. Optional `offline: { key, getItem, setItem }` persists valid JSON for network failures. Use a key function that includes tenant, version, locale and namespace. HTTP errors and malformed responses still reject.
- `subscribe` reports `cacheHit`, `catalogUpdated`, `invalidated`, `loadSuccess`, `loadError`, `fallbackUsed`, `missingKey` and `formatError`. Events omit message values, templates and raw errors. Resolutions through `t.has`, `t.raw` or `t.resolve` can also report fallback use.

### React

```tsx
const { I18nProvider, NamespaceProvider, useSuspenseTranslations, useI18n } =
  createReactI18n(i18n);

function Page() {
  const { t, isReady, error, retry } = useI18n("common");
  if (error) return <button onClick={() => void retry()}>Retry</button>;
  return isReady ? <h1>{t("greeting", { name: "Alex" })}</h1> : null;
}
```

Pass `overrides={{ common: { greeting: "Welcome {name}" } }}` to `I18nProvider`, or `overrides={{ greeting: "Hi {name}" }}` to `NamespaceProvider namespace="common"`. Include all ICU parameters required by the original string. The nearest override wins per key, followed by the active catalog and its fallbacks. Provide localized overrides when the locale changes. Overrides stay local to their subtree. A route's `messages` prop supplies a complete namespace snapshot.

For Suspense, call `useSuspenseTranslations("common")` inside a component below `<Suspense>`. Keep the provider above the boundary. Initial errors propagate to the nearest error boundary. Use `useI18n` for explicit retry controls.

### Formatting and precompilation

```ts
import { createIntlFormatters, formatMessage, precompileMessage } from "@voidmix/intl/format";

const f = createIntlFormatters("en-US", "UTC");
f.currency(1299, "USD");
f.relative(120000, { now: 0 }); // in 2 minutes
f.duration({ hours: 2, minutes: 30 });
f.dateRange(0, 86400000);
f.displayName("JP", "region");

const ast = precompileMessage("en", "Hello {name}");
formatMessage("en", ast, { name: "Alex" });
```

Also available via `useLocale().format` and `i18n.createFormatters(locale)` are `number`, `percent`, `compact`, `unit`, `date`, `numberRange`, `numberToParts`, `dateToParts`, `plural`, `relativeTime` and `list`. `relative` uses elapsed time, with 30-day months and 365-day years. Supply the same `now` for server and client. Engines lacking native range, duration or display-name support use joined endpoints, a localized unit list, or the input code respectively.

The optional ICU AST is JSON-serializable and specific to its locale and rendering mode. Use `precompileMessage(locale, template, true)` with `formatRichMessage`. Only use ASTs produced by a trusted build. Regular message catalogs remain plain strings.

## 7. Translation tooling

```ts
import { pseudoLocalize } from "@voidmix/intl/testing";
import { auditCatalogs } from "@voidmix/intl/audit";

const preview = pseudoLocalize(en, { expansion: 0.3, accents: true, brackets: true, rtl: true });
const { coverage, issues, warnings } = await auditCatalogs(i18n, {
  concurrency: 4,
  ignoreUntranslated: (_locale, _namespace, key) => key === "brand",
});
```

Pseudo-localization transforms literal text while preserving ICU arguments, selectors, and tags. The `rtl` option wraps messages with bidi controls for layout testing. Coverage counts non-empty translations against the default catalog and flags identical strings separately. Issues are reported in configured order.

The bundled CLI accepts a JSON file with `defaultLocale` and either `messages` or `namespaces`, or a trusted ESM module exporting an i18n instance as `default` or `i18n`. Modules run in the local process.

```json
{ "defaultLocale": "en", "messages": { "en": { "title": "Home" }, "zh": { "title": "首页" } } }
```

```sh
npx voidmix-intl audit catalog.json
npx voidmix-intl coverage catalog.json --json --ignore 'default:brand'
npm install -D @babel/parser@7
npx voidmix-intl extract catalog.json src --json
npx voidmix-intl unused catalog.json src --ignore 'errors.*'
```

`audit` and `coverage` exit with code 1 for catalog issues. Configuration or runtime errors exit with code 2. `extract` lists translation references and potential hardcoded JSX text. `unused` reports candidates for review and treats dynamic calls conservatively. Both scan JS, JSX, TS and TSX files without modifying them. Repeat `--ignore` for shared strings or dynamic key families. It does not suppress ICU errors.

## 8. Development

Use Node 22.18+ and Bun 1.4.5 for the build. Run `bun run check` to check types, build the library and playground, verify browser bundle budgets, and test a consumer against the emitted declarations and ESM entrypoints. Run `bun run bench` for local throughput measurements.

### Releasing a version

1. Commit features, fixes, and refactors separately from the version bump. Keep the `version` in `package.json` unchanged during development. Push the changes to `main` and wait for CI to pass.
2. From a clean, up-to-date `main`, run `bun run release minor` for a minor release. The [release script](./scripts/release.mjs) also accepts `patch`, `major`, or an explicit version such as `1.0.1`.
3. The script runs `bun run check`, updates `package.json`, creates a dedicated `chore: release vX.Y.Z` commit, tags that commit as `vX.Y.Z`, and pushes both `main` and the tag to `origin`.
4. The tag triggers the [Publish workflow](./.github/workflows/publish.yml). Verify that the workflow passes, the GitHub Release exists, and the published npm package installs successfully.

Keep published tags on their original release commits so they match npm provenance. Ship corrections in a new version.

## 9. Examples

- [`examples/react`](./examples/react) — Vite + React 19 SPA (`detectClientLocale`, lazy per-locale & per-namespace chunks, ICU `plural` / `select` / `selectordinal` / currency / date / nested rich tags, RTL).
- [`examples/tanstack-start`](./examples/tanstack-start) — TanStack Start SSR + TanStack Router (SSR `createServerFn` locale negotiation, CDN-cacheable localized `/$lang/about` routes with `vary: null` + SEO `hreflang`, route-preloaded lazy namespaces via `<NamespaceProvider>`).

## License

MIT
