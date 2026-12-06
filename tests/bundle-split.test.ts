import { describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const rootDir = join(import.meta.dir, "..");
const playgroundAssetsDir = join(rootDir, "dist-playground/assets");
const libraryDistDir = join(rootDir, "dist");

describe("production Vite chunk splitting & bundle size verification", () => {
  test("splits all 5 languages x 2 namespaces into separate lazy chunks with zero leakage into entry", async () => {
    const jsFiles = Array.from(new Bun.Glob("*.js").scanSync(playgroundAssetsDir)).sort();
    const chunks = await Promise.all(
      jsFiles.map(async (file) => {
        const source = await Bun.file(join(playgroundAssetsDir, file)).text();
        return {
          file,
          source,
          bytes: Buffer.byteLength(source, "utf8"),
          gzipBytes: gzipSync(source).byteLength,
        };
      }),
    );

    const entryChunk = chunks.find((c) => c.file.startsWith("index-"));
    expect(entryChunk).toBeDefined();

    // Unique marker string from each of the 10 (locale, namespace) catalogs
    const markers = [
      { id: "en:common", text: "zero-compile languages" },
      { id: "zh:common", text: "零编译支持" },
      { id: "ja:common", text: "コンパイル不要で" },
      { id: "ru:common", text: "без компиляции" },
      { id: "ar:common", text: "بدون خطوة ترجمة" },
      { id: "en:settings", text: "Workspace Settings" },
      { id: "zh:settings", text: "工作区设置" },
      { id: "ja:settings", text: "ワークスペース設定" },
      { id: "ru:settings", text: "Настройки рабочего пространства" },
      { id: "ar:settings", text: "إعدادات مساحة العمل" },
    ] as const;

    // 1. Entry chunk MUST contain ZERO translated strings from any language or namespace!
    for (const marker of markers) {
      expect(entryChunk!.source).not.toContain(marker.text);
    }

    // 2. Each (locale, namespace) marker MUST live in its own distinct lazy chunk (10 distinct chunks!)
    const chunkFilesByMarker = new Map<string, string>();
    for (const marker of markers) {
      const owners = chunks.filter((c) => c.source.includes(marker.text));
      expect(owners.length).toBe(1);
      chunkFilesByMarker.set(marker.id, owners[0]!.file);
    }

    const uniqueChunkFiles = new Set(chunkFilesByMarker.values());
    expect(uniqueChunkFiles.size).toBe(10);
  });

  test("built library dist entrypoints stay tiny and dependency-free", async () => {
    const entries = ["index.js", "core.js", "server.js", "audit.js"] as const;
    const sizes: Record<string, { raw: number; gzip: number }> = {};

    for (const file of entries) {
      const source = await Bun.file(join(libraryDistDir, file)).text();
      const dtsPath = join(libraryDistDir, file.replace(/\.js$/, ".d.ts"));
      expect(await Bun.file(dtsPath).exists()).toBe(true);
      sizes[file] = {
        raw: Buffer.byteLength(source, "utf8"),
        gzip: gzipSync(source).byteLength,
      };
    }

    // Core & server must stay ultra-lightweight
    expect(sizes["core.js"]!.gzip).toBeLessThan(3500);
    expect(sizes["server.js"]!.gzip).toBeLessThan(2500);
    expect(sizes["index.js"]!.gzip).toBeLessThan(5000);
    expect(sizes["audit.js"]!.gzip).toBeLessThan(3000);

    // Also verify built ESM bundles actually import and work cleanly
    const coreMod = await import(join(libraryDistDir, "core.js"));
    const serverMod = await import(join(libraryDistDir, "server.js"));
    const auditMod = await import(join(libraryDistDir, "audit.js"));
    expect(typeof coreMod.createI18n).toBe("function");
    expect(typeof serverMod.resolveRequestLocale).toBe("function");
    expect(typeof auditMod.assertCatalogsMatch).toBe("function");
  });
});
