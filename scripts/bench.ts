import { createI18n, formatMessage, lookupMessage } from "../src/core";

let result: unknown;
function measure(label: string, count: number, run: (index: number) => unknown) {
  for (let i = 0; i < 100; i++) result = run(i);
  const start = performance.now();
  for (let i = 0; i < count; i++) result = run(i);
  const elapsed = performance.now() - start;
  console.log(`${label}  ${Math.round((count * 1000) / elapsed).toLocaleString("en")} ops/s`);
}

const messages = {
  title: "Workspace settings",
  count: "{n, plural, one {# file} other {# files}}",
} as const;
const app = createI18n({
  locales: ["en", "zh"],
  defaultLocale: "en",
  messages: { en: () => messages, zh: () => ({ title: "设置", count: "{n, number} 个文件" }) },
});
const t = app.createTranslator("en", "default", (await app.load("en")).messages);
const tree = Object.fromEntries(Array.from({ length: 10_000 }, (_, i) => [i, messages]));
const keys = Object.keys(tree).map((key) => key + ".title");
measure("Static translation", 200_000, () => t("title"));
measure("Cached plural", 20_000, (n) => t("count", { n }));
measure("Distinct ICU templates", 2_000, (n) => formatMessage("en", n + " {n}", { n }));
measure("Nested lookup (10k groups)", 100_000, (i) => lookupMessage(tree, keys[i % keys.length]!));
await app.load("zh");
const start = performance.now();
for (let i = 0; i < 5_000; i++) result = await app.load(i % 2 ? "zh" : "en");
console.log(
  `Cached locale load  ${Math.round(5_000_000 / (performance.now() - start)).toLocaleString("en")} ops/s`,
);
if (!result) throw new Error("Missing benchmark result");
