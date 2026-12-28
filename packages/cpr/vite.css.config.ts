import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// Bundles packages/cpr/src/styles/main.css (and its @imports) into a single
// minified file at assets/css/cpr.css, which the client loads through
// api.assets.url("css/cpr.css"). No runtime @import requests, no second
// stylesheet link.
//
// `base` matches api.assets.url() in the extension: CSS `url("/fonts/...")`
// resolves against publicDir (assets/) and is emitted prefixed with base, so
// fonts keep living in assets/fonts/ without being copied or hashed.
export default defineConfig({
  base: "/api/extension-assets/cpr/",
  publicDir: "assets",
  build: {
    outDir: "assets",
    emptyOutDir: false,
    copyPublicDir: false,
    cssMinify: "esbuild",
    rollupOptions: {
      input: fileURLToPath(new URL("./src/styles/main.css", import.meta.url)),
      output: {
        assetFileNames: (assetInfo) =>
          assetInfo.name?.endsWith(".css") ? "css/cpr.css" : "css/[name][extname]",
      },
    },
  },
});
