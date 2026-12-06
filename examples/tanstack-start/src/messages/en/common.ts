export const common = {
  brand: "@voidmix/intl × TanStack Start",
  nav: {
    home: "Home",
    settings: "Settings (Lazy NS)",
    about: "About (Localized URL)",
  },
  language: "Language",
  hero: {
    title: "SSR i18n without a compile step",
    subtitle:
      "Negotiated on the server ({source}) with per-locale chunks and CDN cache isolation.",
  },
  files:
    "{count, plural, =0 {No pending changes in <code>{repo}</code>} one {<strong>#</strong> pending change in <code>{repo}</code>} other {<strong>#</strong> pending changes in <code>{repo}</code>}}",
  about: {
    heading: "Cacheable Localized Route",
    body: "This page resolves its locale exclusively from the URL path (/{locale}/about) without reading cookies, keeping CDN caching intact.",
    switchPublicUrl: "Switch localized URL:",
  },
} as const;
