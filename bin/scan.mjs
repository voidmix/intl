import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

async function* files(path) {
  if ((await stat(path)).isFile()) {
    if (/\.[cm]?[jt]sx?$/.test(path) && !path.endsWith(".d.ts")) yield path;
    return;
  }
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (
      entry.isSymbolicLink() ||
      entry.name.startsWith(".") ||
      ["dist", "build", "node_modules", "coverage"].includes(entry.name)
    )
      continue;
    yield* files(join(path, entry.name));
  }
}

function literal(node) {
  if (node?.type === "StringLiteral") return node.value;
  if (node?.type === "TemplateLiteral" && !node.expressions.length)
    return node.quasis[0].value.cooked;
  return null;
}
const nameOf = (node) => node?.name ?? node?.property?.name;
const factory = new Set([
  "useTranslations",
  "useSuspenseTranslations",
  "useI18n",
  "getTranslator",
  "createTranslator",
]);

export async function scan(paths) {
  const { parse } = await import("@babel/parser").catch(() => {
    throw new Error("Install @babel/parser@7 as a dev dependency to scan source files");
  });
  const references = [],
    hardcoded = [];
  let count = 0;
  for (const root of paths)
    for await (const file of files(root)) {
      count++;
      const ast = parse(await readFile(file, "utf8"), {
        sourceType: "unambiguous",
        sourceFilename: file,
        plugins: [
          /\.[cm]?tsx?$/.test(file) && "typescript",
          !/\.[cm]?ts$/.test(file) && "jsx",
        ].filter(Boolean),
      });
      function walk(node, scope) {
        if (!node?.type) return;
        if (/Function|Method|BlockStatement|Program/.test(node.type)) scope = new Map(scope);
        const loc = { file, line: node.loc?.start.line };
        if (node.type === "VariableDeclarator") {
          const call = node.init?.type === "AwaitExpression" ? node.init.argument : node.init;
          const fn = nameOf(call?.callee);
          if (factory.has(fn)) {
            const args = call.arguments;
            const nsIndex = fn.endsWith("Translator") ? 1 : 0;
            const ns = args[nsIndex] ? literal(args[nsIndex]) : "default";
            const prefix =
              fn === "createTranslator"
                ? args[4]?.properties?.find((p) => p.key?.name === "prefix")?.value
                : args[nsIndex + 1];
            const binding =
              node.id.name ?? node.id.properties?.find((p) => p.key?.name === "t")?.value?.name;
            if (binding)
              scope.set(binding, { namespace: ns, prefix: prefix ? literal(prefix) : "" });
          }
        }
        if (node.type === "CallExpression" || node.type === "OptionalCallExpression") {
          const method = nameOf(node.callee);
          const owner = ["rich", "has", "raw", "resolve"].includes(method)
            ? node.callee.object
            : node.callee;
          const name = nameOf(owner);
          let binding = scope.get(name);
          if (method === "translate" && node.callee.object)
            binding = { namespace: literal(node.arguments[1]), prefix: "" };
          if (binding || name === "t") {
            const key = literal(node.arguments[method === "translate" ? 2 : 0]);
            const { namespace, prefix } = binding ?? { namespace: null, prefix: "" };
            references.push({
              ...loc,
              namespace,
              prefix,
              key: key === null || prefix === null ? null : prefix ? prefix + "." + key : key,
            });
          }
        }
        const text =
          node.type === "JSXText"
            ? node.value
            : node.type === "JSXExpressionContainer"
              ? literal(node.expression)
              : node.type === "JSXAttribute" &&
                  ["placeholder", "title", "alt", "aria-label"].includes(node.name.name)
                ? literal(node.value)
                : null;
        if (text && /\p{L}/u.test(text)) hardcoded.push({ ...loc, text: text.trim() });
        for (const value of Object.values(node)) {
          if (Array.isArray(value)) for (const child of value) walk(child, scope);
          else if (value?.type) walk(value, scope);
        }
      }
      walk(ast.program, new Map());
    }
  if (!count) throw new Error("No JS or TS files found");
  return { references, hardcoded };
}
