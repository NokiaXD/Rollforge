/// <reference types="vitest" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import tailwindcss from "@tailwindcss/vite";

function readServerCoreVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, "../server/package.json"), "utf8")) as {
      version?: string;
    };
    return typeof pkg.version === "string" ? pkg.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export default defineConfig({
  plugins: [preact(), tailwindcss()],
  define: {
    __ROLLFORGE_CORE_VERSION__: JSON.stringify(readServerCoreVersion()),
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3000",
      "/socket.io": { target: "http://localhost:3000", ws: true },
      "/uploads": "http://localhost:3000",
    },
  },
  test: {
    environment: "jsdom",
    globals: false,
  },
});