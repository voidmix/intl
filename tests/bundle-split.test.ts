import { describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const rootDir = join(import.meta.dir, "..");
const playgroundAssetsDir = join(rootDir, "dist-playground/assets");
const libraryDistDir = join(rootDir, "dist");

describe("production Vite chunk splitting & bundle size verification", () => {
  test("splits all 5 languages x 2 namespaces into separate lazy chunks with zero leakage into entry", async () => {
    const jsFiles = Array.from(new Bun.Glob("*.js").scanSync(playgroundAssetsDir)).sort();
    const chunks = await Promise.all(
      jsFiles.map(async (file) => ({
        file,
        source: await Bun.file(join(playgroundAssetsDir, file)).text(),
      })),
    );

    const entryChunk = chunks.find((c) => c.file.startsWith("index-"));
    expect(entryChunk).toBeDefined();

    // Unique marker string from each of the 10 (locale, namespace) catalogs
    const markers = [
      "zero-compile languages",
      "零编译支持",
      "コンパイル不要で",
      "без компиляции",
      "بدون خطوة ترجمة",
      "Workspace Settings",
      "工作区设置",
      "ワークスペース設定",
      "Настройки рабочего пространства",
      "إعدادات مساحة العمل",
    ] as const;

    const uniqueChunkFiles = new Set<string>();
    for (const marker of markers) {
      expect(entryChunk!.source).not.toContain(marker);
      const owners = chunks.filter((c) => c.source.includes(marker));
      expect(owners.length).toBe(1);
      uniqueChunkFiles.add(owners[0]!.file);
    }
    expect(uniqueChunkFiles.size).toBe(10);
  });

  test("browser consumers stay within gzip budgets including shared chunks and ICU", async () => {
    const dir = await mkdtemp(join(rootDir, ".bundle-test-"));
    const cases = [
      // v1 includes request cancellation, cache policy, subscriptions and native formatters.
      ["core", "createI18n", 15_000],
      ["index", "createI18n, createReactI18n", 18_000],
      ["format", "createIntlFormatters", 2_000],
      ["testing", "pseudoLocalize", 11_500],
      ["loader", "httpLoader", 1_000],
      ["server", "resolveRequestLocale", 2_000],
      ["audit", "assertCatalogsMatch", 13_000],
    ] as const;
    try {
      for (const [name, imports, budget] of cases) {
        const entry = join(dir, name + ".js");
        const specifier = name === "index" ? "@voidmix/intl" : "@voidmix/intl/" + name;
        await writeFile(entry, `export { ${imports} } from "${specifier}";`);
        const result = await Bun.build({
          entrypoints: [entry],
          target: "browser",
          minify: true,
          external: ["react"],
        });
        expect(result.success).toBe(true);
        expect(result.outputs).toHaveLength(1);
        const bytes = gzipSync(await result.outputs[0]!.text()).byteLength;
        console.log(`${specifier} (${imports}) gzip ${bytes} bytes`);
        expect(bytes).toBeLessThan(budget);
      }
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  test("built ESM entrypoints and declarations are available", async () => {
    const entries = [
      "index.js",
      "core.js",
      "server.js",
      "audit.js",
      "format.js",
      "loader.js",
      "testing.js",
    ] as const;
    for (const file of entries) {
      const dtsPath = join(libraryDistDir, file.replace(/\.js$/, ".d.ts"));
      expect(await Bun.file(dtsPath).exists()).toBe(true);
    }

    // Also verify built ESM bundles actually import and work cleanly
    const coreMod = await import(join(libraryDistDir, "core.js"));
    const serverMod = await import(join(libraryDistDir, "server.js"));
    const auditMod = await import(join(libraryDistDir, "audit.js"));
    expect(typeof coreMod.createI18n).toBe("function");
    expect(typeof serverMod.resolveRequestLocale).toBe("function");
    expect(typeof auditMod.assertCatalogsMatch).toBe("function");
  });
});
