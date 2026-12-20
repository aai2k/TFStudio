import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import appPackage from "./package.json" with { type: "json" };
import { scriptApi } from "./scripts/scriptApi.ts";

const demoFile = (path: string) => fileURLToPath(new URL(`./demo/${path}`, import.meta.url));
const commit = process.env.GITHUB_SHA?.match(/^[a-f0-9]{12}/)?.[0];
const buildStamp = `${appPackage.version}+${commit ?? "dev"}`;

const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: { headers },
  preview: { headers },
  root: demoFile(""),
  base: "/demo/",
  plugins: [
    react(),
    scriptApi(),
    {
      name: "stamp-demo-telemetry",
      transformIndexHtml: (html) => html.replace('data-build="dev"', `data-build="${buildStamp}"`),
    },
  ],
  resolve: {
    alias: [
      // Swap the installer at the shared entry point. The desktop bridge and
      // its native-window side effects are outside the demo bundle.
      { find: /^\.\/backend\/electronApi\.ts$/, replacement: demoFile("host.ts") },
      { find: /^@tauri-apps\/api\/(core|event)$/, replacement: demoFile("nativeCommands.ts") },
    ],
  },
  build: {
    cssMinify: false,
  },
});
