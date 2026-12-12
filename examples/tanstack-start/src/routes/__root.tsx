import { getHtmlLocaleProps } from "@voidmix/intl/server";
import { createRootRoute, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { I18nProvider, i18n, LOCALE_STORAGE_KEY, useI18n, type AppLocale } from "../i18n";
import { loadRootLocale } from "../locale";

const LOCALE_LABELS: Record<AppLocale, string> = {
  en: "English",
  zh: "简体中文",
  ja: "日本語",
  ar: "العربية (RTL)",
};

export const Route = createRootRoute({
  loader: () => loadRootLocale(),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "@voidmix/intl × TanStack Start" },
    ],
  }),
  component: AppFrame,
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  const { locale, messages, fallbackMessages } = Route.useLoaderData();

  return (
    <html {...getHtmlLocaleProps(locale)}>
      <head>
        <HeadContent />
      </head>
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", lineHeight: 1.6 }}>
        <I18nProvider
          i18n={i18n}
          initialLocale={locale}
          initialMessages={messages}
          initialFallbackMessages={fallbackMessages}
          storageKey={LOCALE_STORAGE_KEY}
          storage="both"
        >
          {children}
        </I18nProvider>
        <Scripts />
      </body>
    </html>
  );
}

function AppFrame() {
  const { locale, locales, isLoading, setLocale, t } = useI18n("common");

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: "24px 20px" }}>
      <header
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 16,
          justifyContent: "space-between",
          alignItems: "center",
          paddingBottom: 16,
          marginBottom: 24,
          borderBottom: "1px solid #e4e4e7",
        }}
      >
        <strong>{t("brand")}</strong>
        <nav style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <Link to="/">{t("nav.home")}</Link>
          <Link to="/settings">{t("nav.settings")}</Link>
          <Link to="/$lang/about" params={{ lang: locale }}>
            {t("nav.about")}
          </Link>
        </nav>
        <label>
          {t("language")}:{" "}
          <select
            value={locale}
            disabled={isLoading}
            onChange={(event) => void setLocale(event.target.value as AppLocale)}
          >
            {locales.map((item) => (
              <option key={item} value={item}>
                {LOCALE_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
      </header>
      <Outlet />
    </div>
  );
}
