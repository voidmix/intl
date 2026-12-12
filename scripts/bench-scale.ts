import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { mkdir, writeFile } from "node:fs/promises";
import { createI18n, createReactI18n } from "../src/index";

const app = createI18n({
  locales: ["en"],
  defaultLocale: "en",
  messages: { en: { hello: "Hello {name}" } },
});
const r = createReactI18n(app);
function Row({ name }: { name: string }) {
  return h("p", null, r.useTranslations()("hello", { name }));
}
const view = h(r.I18nProvider, {
  i18n: app,
  children: Array.from({ length: 1000 }, (_, i) => h(Row, { name: String(i), key: i })),
});
const start = performance.now();
const output = renderToString(view);
if (!output.includes("Hello 999")) throw new Error("SSR output mismatch");
console.log("1,000 React SSR consumers:", Math.round(performance.now() - start), "ms");

const groups = Array.from(
  { length: 100 },
  (_, i) => `g${i}: {${Array.from({ length: 100 }, (_, j) => `k${j}: "Hi {name}"`).join(",")}}`,
);
await mkdir(".output", { recursive: true });
await writeFile(
  ".output/scale.ts",
  `
import {createI18n} from "../src/core";
const app = createI18n({locales:["en"],defaultLocale:"en", messages:{en:{${groups.join(",")}}}});
const t=await app.getTranslator("en","default");
t("g99.k99",{name:"Zack"});
// @ts-expect-error unknown key
t("g99.k100",{name:"Zack"});
// @ts-expect-error missing ICU argument
t("g10.k10");
`,
);
const child = Bun.spawn(
  [
    "bun",
    "run",
    "tsc",
    "--ignoreConfig",
    "--noEmit",
    "--strict",
    "--skipLibCheck",
    "--target",
    "es2022",
    "--module",
    "esnext",
    "--moduleResolution",
    "bundler",
    "--extendedDiagnostics",
    ".output/scale.ts",
  ],
  { stdout: "inherit", stderr: "inherit" },
);
process.exitCode = await child.exited;
