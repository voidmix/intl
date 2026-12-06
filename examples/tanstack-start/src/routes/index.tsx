import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useI18n } from "../i18n";
import { Route as RootRoute } from "./__root";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  const { source } = RootRoute.useLoaderData();
  const { t } = useI18n("common");
  const [count, setCount] = useState(2);

  return (
    <main>
      <h1>{t("hero.title")}</h1>
      <p style={{ color: "#52525b" }}>{t("hero.subtitle", { source })}</p>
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
      <div style={{ display: "flex", gap: 8 }}>
        {[0, 1, 2, 3, 12, 1200].map((n) => (
          <button key={n} type="button" onClick={() => setCount(n)}>
            {n}
          </button>
        ))}
      </div>
    </main>
  );
}
