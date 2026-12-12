#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createI18n } from "../dist/core.js";
import { auditCatalogs, flattenCatalog } from "../dist/audit.js";
import { assertMessageTree } from "../dist/loader.js";

const help = `Usage: voidmix-intl <audit|coverage|unused|extract> <catalog.json|app.mjs> [source paths...]
  JSON: { "defaultLocale": "en", "messages": { "en": {...}, "zh": {...} } }
  Or export an i18n instance as the default or named "i18n" export.
  --json                 Print structured output
  --ignore <pattern>     Repeatable key or namespace:key glob (*)
  --concurrency <n>      Concurrent locale checks (default 4)
  Source analysis requires @babel/parser 7. It never modifies files.`;

async function loadApp(path) {
  if (path.endsWith(".json")) {
    const config = JSON.parse(await readFile(path, "utf8"));
    const namespaces = config.namespaces ?? { default: config.messages };
    const catalogs = Object.values(namespaces);
    if (!catalogs.length || !catalogs.every((c) => c && typeof c === "object" && !Array.isArray(c)))
      throw new Error("Provide messages or namespaces in the JSON file");
    const locales = [...new Set(catalogs.flatMap((c) => Object.keys(c)))];
    if (!locales.includes(config.defaultLocale)) throw new Error("Unknown defaultLocale");
    for (const ns of catalogs) for (const locale of locales) assertMessageTree(ns[locale]);
    return createI18n({ locales, namespaces, defaultLocale: config.defaultLocale });
  }
  const module = await import(pathToFileURL(resolve(path)).href);
  return module.i18n ?? module.default;
}

async function main() {
  const {
    positionals: [command, path, ...sources],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
      ignore: { type: "string", multiple: true, default: [] },
      concurrency: { type: "string", default: "4" },
    },
  });
  if (values.help) return console.log(help);
  if (!path || !["audit", "coverage", "extract", "unused"].includes(command)) throw new Error(help);
  const app = await loadApp(path);
  if (!app?.load) throw new Error("Expected an i18n instance");
  const patterns = values.ignore.map(
    (glob) =>
      new RegExp(
        "^" +
          glob
            .split("*")
            .map((s) => s.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&"))
            .join(".*") +
          "$",
      ),
  );
  const ignore = (ns, key) => patterns.some((re) => re.test(key) || re.test(ns + ":" + key));
  if (command === "audit" || command === "coverage") {
    const report = await auditCatalogs(app, {
      concurrency: Number(values.concurrency),
      ignoreUntranslated: (_, ns, key) => ignore(ns, key),
    });
    if (values.json) console.log(JSON.stringify(report, null, 2));
    else {
      console.table(
        report.coverage.map((r) => ({
          ...r,
          coverage: r.total ? ((100 * r.translated) / r.total).toFixed(1) + "%" : "—",
        })),
      );
      for (const item of [...report.issues, ...report.warnings])
        console.log(
          `[${item.locale}/${item.namespace}] ${item.key} ${item.kind} ${item.detail ?? ""}`,
        );
    }
    if (!report.ok) process.exitCode = 1;
    return;
  }
  if (!sources.length) throw new Error("Supply source files or directories for " + command);
  const { scan } = await import("./scan.mjs");
  const found = await scan(sources);
  const { messages } = await app.load(app.defaultLocale);
  const keys = Object.entries(messages).flatMap(([ns, tree]) =>
    [...flattenCatalog(tree).keys()].map((key) => ({ namespace: ns, key })),
  );
  const unused = keys.filter(
    ({ namespace, key }) =>
      !ignore(namespace, key) &&
      !found.references.some(
        (r) =>
          (!r.namespace || r.namespace === namespace) &&
          (r.key === key || (r.key === null && (!r.prefix || key.startsWith(r.prefix + ".")))),
      ),
  );
  const result =
    command === "unused"
      ? { candidates: unused, dynamic: found.references.filter((r) => !r.key) }
      : found;
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else
    for (const [name, rows] of Object.entries(result)) {
      console.log(name + " (" + rows.length + ")");
      if (rows.length) console.table(rows);
    }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
