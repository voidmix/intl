import { useState } from "react";
import { useI18n, type AppLocale } from "./i18n";

const LOCALE_LABELS: Record<AppLocale, string> = {
  en: "English",
  zh: "简体中文",
  ja: "日本語",
  ar: "العربية (RTL)",
};

function SettingsCard() {
  const { t, isReady } = useI18n("settings");
  const common = useI18n("common");
  const [seats, setSeats] = useState(3);

  if (!isReady) return <p>{common.t("loading")}</p>;

  return (
    <section style={{ marginTop: 20, padding: 16, border: "1px solid #e4e4e7", borderRadius: 10 }}>
      <h2 style={{ marginTop: 0 }}>{t("heading")}</h2>
      <p>{t("plan", { plan: "Pro", price: 29 })}</p>
      <p>{t("renewsOn", { date: new Date(Date.UTC(2026, 11, 31)) })}</p>
      <p>{t("seats", { count: seats })}</p>
      <div style={{ display: "flex", gap: 8 }}>
        {[0, 1, 2, 3, 12, 100].map((n) => (
          <button key={n} type="button" onClick={() => setSeats(n)}>
            {n}
          </button>
        ))}
      </div>
    </section>
  );
}

export function App() {
  const { locale, dir, locales, isLoading, setLocale, t } = useI18n("common");
  const [count, setCount] = useState(2);
  const [role, setRole] = useState<"admin" | "member" | "guest">("admin");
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
        <h1 style={{ margin: 0, fontSize: 22 }}>{t("title")}</h1>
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

      <p style={{ color: "#52525b" }}>{t("subtitle")}</p>
      <p>{t("greeting", { name: "Zack" })}</p>
      <p>
        {t("role", { role })} · {t("rank", { place: 2 })}
      </p>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {(["admin", "member", "guest"] as const).map((nextRole) => (
          <button key={nextRole} type="button" onClick={() => setRole(nextRole)}>
            {nextRole}
          </button>
        ))}
      </div>

      <p>
        {t.rich(
          "files",
          {
            strong: (c) => <strong>{c}</strong>,
            code: (c) => <code>{c}</code>,
          },
          { count, repo: "kipivo" },
        )}
      </p>
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {[0, 1, 2, 3, 11, 1200].map((n) => (
          <button key={n} type="button" onClick={() => setCount(n)}>
            {n}
          </button>
        ))}
      </div>

      <p>
        {t.rich("tos", {
          terms: (c) => <a href="#terms">{c}</a>,
          privacy: (c) => <a href="#privacy">{c}</a>,
        })}
      </p>

      <button type="button" onClick={() => setShowSettings((prev) => !prev)}>
        {showSettings ? t("hideSettings") : t("openSettings")}
      </button>

      {showSettings && <SettingsCard />}
    </main>
  );
}
