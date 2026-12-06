# @voidmix/intl

Zero-compile, ICU MessageFormat powered, type-safe, lazy-loaded i18n for **React**, **TanStack Start / Router**, **Tauri Desktop**, and **React Native / Expo**.

- **Zero compile step** — plain TypeScript `as const` dictionaries, no codegen, no `generated/` folder, instant Go-to-Definition and Find All References.
- **Full ICU MessageFormat** — powered by FormatJS `intl-messageformat` (`plural`, `select`, `selectordinal`, `#` localized numbers, `number` / currency / percent skeletons, `date` / `time`, custom named `formats`, and rich `<tag>` elements — even nested inside `plural`/`select`), with an O(1) fast path for static strings (including normal English contractions), true LRU caching, `timeZone` pinning for SSR hydration safety, and graceful `onError` fallback.
- **Compile-time ICU type inference** — powered by `@schummar/icu-type-parser` (0 runtime bytes): `{count, plural, ...}` requires `number`, `{role, select, admin {...} member {...} other {...}}` autocompletes `"admin" | "member"`, `{date, date}` requires `Date | number`, `useTranslations("settings", "billing")` supports typed nested key scoping, and `t.rich` checks `<tag>` renderer keys.
- **ICU AST CI audit** — `@voidmix/intl/audit` parses every catalog's real ICU AST to catch syntax errors, missing/extra keys, `{param}` typos, argument type mismatches (`date` vs `number`), and `<tag>` mismatches in one line of test.
- **Per-locale & per-namespace code splitting** — each `(locale, namespace)` splits into its own lazy chunk. Supporting 10 languages still ships only 1 language to the browser.
- **SSR + CDN cache isolation** — `@voidmix/intl/server` resolves URL-prefixed public routes with `vary: null` (CDN-cacheable) and dynamic routes via Cookie → `Accept-Language` → default with `Vary: Cookie, Accept-Language`, plus SEO `hreflang` link generation and automatic RTL (`dir="rtl"`).

## Install

```bash
bun add @voidmix/intl
# or
npm install @voidmix/intl
```

## Entrypoints

| Import | Environment | What's inside |
|---|---|---|
| `@voidmix/intl` | React (Web / Desktop / Mobile) | `I18nProvider`, `NamespaceProvider`, `createReactI18n`, `detectClientLocale`, `renderMarkup`, pluggable `LocaleStorageAdapter`, plus core & server helpers |
| `@voidmix/intl/core` | Platform-agnostic (Zero React, Zero DOM) | `createI18n`, `formatMessage`, `formatRichMessage`, `createIntlFormatters`, `readErrorDetails`, `translateErrorCode`, `translateKnownErrorCode`, `parseMarkup`, `stripMarkup`, TS types |
| `@voidmix/intl/server` | Server / Edge / Workers (Zero React, Zero DOM) | `resolveRequestLocale`, `resolveRequestLocaleHint`, `parseAcceptLanguage`, `parseLocaleCookie`, `serializeLocaleCookie`, `stripLocaleFromPathname`, `localizePathname`, `getAlternateLinks`, `getHtmlLocaleProps` |
| `@voidmix/intl/audit` | Tests / CI | `auditCatalogs`, `assertCatalogsMatch`, `compareMessageCatalogs`, `assertMessageCatalogParity` (ICU AST validation for syntax, keys, arg names/types, and rich tags) |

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

## 5. Examples

- [`examples/react`](./examples/react) — Vite + React 19 SPA (`detectClientLocale`, lazy per-locale & per-namespace chunks, ICU `plural` / `select` / `selectordinal` / currency / date / nested rich tags, RTL).
- [`examples/tanstack-start`](./examples/tanstack-start) — TanStack Start SSR + TanStack Router (SSR `createServerFn` locale negotiation, CDN-cacheable localized `/$lang/about` routes with `vary: null` + SEO `hreflang`, route-preloaded lazy namespaces via `<NamespaceProvider>`).

## License

MIT
