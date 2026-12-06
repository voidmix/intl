# TanStack Start (SSR) Example

Demonstrates `@voidmix/intl` in a full **TanStack Start + TanStack Router** SSR app:

- **SSR locale negotiation** (`src/locale.ts`) via `createServerFn` + `resolveRequestLocale`:
  - Dynamic routes (`/`, `/settings`) negotiate Cookie → `Accept-Language` → default and set `Vary: Cookie, Accept-Language`
  - Localized public routes (`/$lang/about`) resolve strictly from the URL path with `vary: null` and `Cache-Control: public, max-age=300`
- **Zero-FOUC HTML attributes** (`src/routes/__root.tsx`) via `<html {...getHtmlLocaleProps(locale)}>` (`lang` + `dir="rtl"` for Arabic)
- **Route-level lazy namespace SSR preloading** (`src/routes/settings.tsx`) via `loader` + `<NamespaceProvider namespace="settings" ...>`
- **SEO `hreflang` links** (`src/routes/$lang.about.tsx`) via `getAlternateLinks`
- **One-line CI ICU AST parity check** (`src/i18n.test.ts`)

## Run locally

```bash
# Build the library from repo root first
bun run build

cd examples/tanstack-start
bun install
bun run dev
```
