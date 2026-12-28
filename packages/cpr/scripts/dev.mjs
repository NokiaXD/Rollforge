#!/usr/bin/env node
// Builds the server bundle once, then watches the client and CSS bundles in
// parallel. Kept in Node (Vite JS API) to avoid shell-specific background
// operators on Windows.
import { build } from "vite";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = (name) => resolve(root, name);

await build({ root, configFile: config("vite.server.config.ts") });
await build({ root, configFile: config("vite.css.config.ts") });

await Promise.all([
  build({ root, configFile: config("vite.config.ts"), build: { watch: {} } }),
  build({ root, configFile: config("vite.css.config.ts"), build: { watch: {} } }),
]);
