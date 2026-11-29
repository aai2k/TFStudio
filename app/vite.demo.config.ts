import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const demoFile = (path: string) => fileURLToPath(new URL(`./demo/${path}`, import.meta.url));

const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: { headers },
  preview: { headers },
  root: demoFile(""),
  base: "/demo/",
  plugins: [react()],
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
