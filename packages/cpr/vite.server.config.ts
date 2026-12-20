import { defineConfig } from "vite";

// Builds packages/cpr/src/main.server.ts → dist/main.server.js as a single
// self-contained ESM file without clearing dist/main.client.js.

export default defineConfig({
  build: {
    lib: {
      entry: "src/main.server.ts",
      formats: ["es"],
      fileName: () => "main.server.js",
    },
    rollupOptions: {
      external: [/^node:/],
      output: {
        inlineDynamicImports: true,
      },
    },
    outDir: "dist",
    emptyOutDir: false,
  },
});
