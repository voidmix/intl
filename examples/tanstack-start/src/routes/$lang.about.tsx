import { getAlternateLinks } from "@voidmix/intl/server";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { i18n, useI18n } from "../i18n";

export const Route = createFileRoute("/$lang/about")({
  beforeLoad: ({ params }) => {
    if (!i18n.isLocale(params.lang)) {
      throw notFound();
    }
  },
  headers: () => ({
    "Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
  }),
  head: ({ params }) => ({
    links: getAlternateLinks(`/${params.lang}/about`, {
      origin: "https://example.com",
      locales: i18n.locales,
      defaultLocale: i18n.defaultLocale,
    }),
  }),
  component: LocalizedAboutPage,
});

function LocalizedAboutPage() {
  const { locale, locales, t } = useI18n("common");

  return (
    <main>
      <h1>{t("about.heading")}</h1>
      <p>{t("about.body", { locale })}</p>
      <p>
        {t("about.switchPublicUrl")}{" "}
        {locales.map((item) => (
          <Link
            key={item}
            to="/$lang/about"
            params={{ lang: item }}
            style={{ marginInlineEnd: 10 }}
          >
            /{item}/about
          </Link>
        ))}
      </p>
    </main>
  );
}
