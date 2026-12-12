import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    core: "src/core.ts",
    server: "src/server.ts",
    audit: "src/audit.ts",
  },
  fixedExtension: false,
  dts: true,
  sourcemap: true,
  deps: {
    neverBundle: ["react", "intl-messageformat"],
  },
});
