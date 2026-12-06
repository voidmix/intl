import { detectClientLocale } from "@voidmix/intl";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { I18nProvider, i18n } from "./i18n";

async function bootstrap() {
  const initialLocale = detectClientLocale(i18n, {
    storageKey: "example_react_locale",
    storage: "localStorage",
  });
  const payload = await i18n.load(initialLocale, ["common"]);

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <I18nProvider
        i18n={i18n}
        initialLocale={payload.locale}
        initialMessages={payload.messages}
        storageKey="example_react_locale"
        storage="localStorage"
      >
        <App />
      </I18nProvider>
    </StrictMode>,
  );
}

void bootstrap();
