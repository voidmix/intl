# React (Vite SPA) Example

Demonstrates `@voidmix/intl` in a standard Vite + React 19 SPA:

- Client locale auto-detection via `detectClientLocale` (`localStorage` → `navigator.languages` → default)
- Lazy per-locale & per-namespace code splitting (`common` loaded at startup, `settings` loaded on demand with `isReady`)
- Full ICU MessageFormat (`plural`, `select`, `selectordinal`, currency skeletons, date formatting, rich `<tag>` inside `plural`)
- Automatic `<html lang dir>` RTL sync (`ar`)
- One-line CI ICU AST parity check in `src/i18n.test.ts`

## Run locally

```bash
# Build the library from repo root first
bun run build

cd examples/react
bun install
bun run dev
```
