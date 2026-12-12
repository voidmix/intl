import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { NamespaceProvider, useTranslations } from "../i18n";
import { loadSettingsLocale } from "../locale";

export const Route = createFileRoute("/settings")({
  loader: () => loadSettingsLocale(),
  component: SettingsRoute,
});

function SettingsRoute() {
  const { locale, settings, fallbackMessages } = Route.useLoaderData();

  return (
    <NamespaceProvider
      namespace="settings"
      locale={locale}
      messages={settings}
      fallbackMessages={fallbackMessages}
    >
      <SettingsContent />
    </NamespaceProvider>
  );
}

function SettingsContent() {
  const t = useTranslations("settings");
  const [seats, setSeats] = useState(3);

  return (
    <main>
      <h1>{t("heading")}</h1>
      <p>{t("plan", { plan: "Pro", price: 29 })}</p>
      <p>{t("renewsOn", { date: new Date(Date.UTC(2026, 11, 31)) })}</p>
      <p>{t("seats", { count: seats })}</p>
      <div style={{ display: "flex", gap: 8 }}>
        {[0, 1, 2, 3, 11, 100].map((n) => (
          <button key={n} type="button" onClick={() => setSeats(n)}>
            {n}
          </button>
        ))}
      </div>
    </main>
  );
}
