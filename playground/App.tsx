import { useState } from "react";
import { useI18n, useTranslations, type AppLocale } from "./i18n";

const LOCALE_LABELS: Record<AppLocale, string> = {
  en: "English",
  zh: "简体中文",
  ja: "日本語",
  ru: "Русский",
  ar: "العربية (RTL)",
};

function SettingsPanel() {
  const t = useTranslations("settings");
  const [seats, setSeats] = useState(2);

  return (
    <section
      style={{
        marginTop: 24,
        padding: 16,
        borderRadius: 12,
        border: "1px solid #d4d4d8",
      }}
    >
      <h2>{t("title")}</h2>
      <p>{t("billing.plan", { plan: "Pro", price: 29 })}</p>
      <p>{t("billing.seats", { count: seats })}</p>
      <p>{t("billing.renewsOn", { date: new Date(Date.UTC(2026, 11, 31)) })}</p>
      <div style={{ display: "flex", gap: 8 }}>
        {[0, 1, 2, 3, 5, 11, 21, 100].map((n) => (
          <button key={n} type="button" onClick={() => setSeats(n)}>
            {n}
          </button>
        ))}
      </div>
      <p>
        {t.rich(
          "dangerZone",
          {
            name: (children) => <code>{children}</code>,
          },
          { workspace: "kipivo-core" },
        )}
      </p>
    </section>
  );
}

export function App() {
  const { locale, dir, locales, isLoading, setLocale, t, format } = useI18n("common");
  const [count, setCount] = useState(2);
  const [showSettings, setShowSettings] = useState(false);

  return (
    <main
      dir={dir}
      style={{
        maxWidth: 680,
        margin: "40px auto",
        padding: "0 20px",
        fontFamily: "system-ui, sans-serif",
        lineHeight: 1.6,
      }}
    >
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong>{t("brand")}</strong>
        <label>
          {t("switchLanguage")}:{" "}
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

      <h1>{t("hero.title", { count: locales.length })}</h1>
      <p>{t("hero.subtitle")}</p>
      <p>{t("greeting", { name: "Zack" })}</p>
      <p>
        {t("roleBadge", { role: "admin" })} · {t("rank", { place: 2 })}
      </p>
      <p>{t("files", { count, repo: "kipivo" })}</p>
      <div style={{ display: "flex", gap: 8 }}>
        {[0, 1, 2, 3, 5, 11, 21, 100].map((n) => (
          <button key={n} type="button" onClick={() => setCount(n)}>
            {format.number(n)}
          </button>
        ))}
      </div>

      <p>
        {t.rich("tos", {
          terms: (children) => <a href="#terms">{children}</a>,
          privacy: (children) => <a href="#privacy">{children}</a>,
        })}
      </p>
      <p>{t("literalBraces", { env: "production" })}</p>

      <button type="button" onClick={() => setShowSettings((prev) => !prev)}>
        {showSettings ? t("closeSettings") : t("openSettings")}
      </button>

      {showSettings && <SettingsPanel />}
    </main>
  );
}
