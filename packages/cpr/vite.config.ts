import { defineConfig } from "vite";

// Builds packages/cpr/src/main.client.ts → dist/main.client.js as a single
// self-contained ESM file (no shared chunks / relative imports, since the host
// serves only <root>/dist/main.client.js at /api/extension-sources/cpr.js).

export default defineConfig({
  esbuild: {
    jsx: "transform",
    jsxFactory: "h",
    jsxFragment: "Fragment",
    jsxInject: undefined,
  },
  build: {
    lib: {
      entry: "src/main.client.ts",
      formats: ["es"],
      fileName: () => "main.client.js",
    },
    rollupOptions: {
      external: ["preact", "preact/hooks"],
      output: {
        inlineDynamicImports: true,
      },
    },
    outDir: "dist",
    emptyOutDir: false,
  },
});
