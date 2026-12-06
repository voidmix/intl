import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    core: "src/core.ts",
    server: "src/server.ts",
    audit: "src/audit.ts",
  },
  format: ["esm"],
  fixedExtension: false,
  dts: true,
  clean: true,
  sourcemap: true,
  deps: {
    neverBundle: ["react", "react/jsx-runtime", "intl-messageformat"],
  },
});
