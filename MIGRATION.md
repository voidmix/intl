# Moving from 0.3.x to 1.0

The package remains ESM with Node 20+ support. React 18+ is an optional peer for the root entry. Non-React consumers should use the subpaths. Existing zero-argument loaders remain valid.

## Before deploying

1. Pass both `messages` and `fallbackMessages` to React when rendering a server payload. This includes cache-only fallbacks that happened to be available on the server. A seeded namespace resolves from its snapshot. If your app previously relied on ambient cache state during hydration, it may now show a key. For a predictable set of fallbacks across requests, configure `fallbackLoading: "eager"`. Only share instances containing application-wide catalogs.
2. Use `await i18n.getTranslator(locale, namespace)` in request handlers. To recreate a translator from a serialized payload, call `i18n.createTranslator(p.locale, ns, p.messages, undefined, { snapshot: true, fallbackMessages: p.fallbackMessages })`. Low-level translators without `snapshot` retain access to the instance cache. Translators capture a point in time. Acquire a new one after refreshing catalogs.
3. Ensure `defaultLocale` belongs to `locales`. Loader functions now receive a context object. Wrap functions with unrelated optional arguments in a zero-argument lambda. `load` and `reload` can reject. Handle explicit failures, including aborts.
4. Review locale negotiation. Invalid weights are ignored. A zero weight excludes a language range from header matching, with more specific ranges taking precedence. A wildcard alone supplies no specific locale hint. A configured default can still be used when no hint matches. Explicit script subtags affect direction, including `az-Arab` and `ku-Latn`. Bare `ha` and `ku` default to LTR. Supply `rtlLocales` for application-specific RTL exceptions.
5. Run `assertCatalogsMatch`. Empty strings, ambiguous dotted paths, changes between cardinal and ordinal plurals, and divergent explicit numeric branches such as `=0` can now fail CI. Locale-specific CLDR categories remain independent. Unchanged strings are warnings. Remove ambiguous keys, preserve explicit branches, and use `ignoreUntranslated` for shared strings.
6. `useI18n().isLoading` now covers an unresolved namespace as well as a locale switch. Use `useLocale().isLoading` for just the switch. Check `error` before showing a loading screen. Use `retry()` for a failed namespace. A suspended subtree needs a stable provider above its Suspense boundary and an error boundary for failed requests.

## Operational choices

Cache TTL and request deadlines are opt-in. Cache entries have no time or capacity limit by default. `invalidate` evicts a translation and signals its loader to stop. Subscribed React readers request it again. `reload` preserves the last valid data until each replacement succeeds. `clearCache` drops the instance cache and pending writes. It does not erase provider-local snapshots or persistent storage.

The CLI ships as `voidmix-intl`. Audit and coverage need no parser peer. Source scans require `@babel/parser@7` in the consuming project. They are advisory. Dynamic access, wrappers, aliases and generated code can affect results. No command deletes or edits source files.

## Size and performance

Browser measurements use Bun 1.4.5, minification, gzip, and external React. They include shared ICU code for consumers that use it. The core and React budgets increase to accommodate the cache, event, formatting and subscription APIs.

| Consumer | 0.3.0 gzip | 1.0 budget (bytes) |
| --- | ---: | ---: |
| createI18n | 12,441 | 15,000 |
| createI18n + createReactI18n | 14,721 | 18,000 |
| resolveRequestLocale | 1,056 | 2,000 |
| assertCatalogsMatch | 11,342 | 13,000 |
| createIntlFormatters only | — | 2,000 |
| httpLoader | — | 1,000 |
| pseudoLocalize | — | 11,500 |

Run `bun run check` for measured sizes, `bun run bench` for translation and lookup throughput, and `bun run bench:scale` for a 10,000-key type check and 1,000 React SSR consumers.
