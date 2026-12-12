import { defineConfig } from "tsup";

export default defineConfig({
  entry: { "main.client": "src/client.ts" },
  format: ["esm"],
  outDir: "dist",
  clean: true,
  splitting: false,
  minify: false,
  noExternal: ["three", "cannon-es"],
  esbuildPlugins: [
    {
      name: "inline-physics-worker",
      setup(build) {
        build.onLoad({ filter: /physicsWorkerCode\.ts$/ }, async () => {
          const res = await build.esbuild.build({
            entryPoints: ["src/physicsWorker.ts"],
            bundle: true,
            write: false,
            format: "iife",
            platform: "browser",
            target: "es2020",
            minify: true,
          });
          const code = res.outputFiles?.[0]?.text ?? "";
          return {
            contents: `export const PHYSICS_WORKER_CODE = ${JSON.stringify(code)};`,
            loader: "js",
          };
        });
      },
    },
  ],
  outExtension: () => ({ js: ".js" }),
});
