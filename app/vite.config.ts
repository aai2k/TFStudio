import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { builtinModules } from "node:module";
import process from "node:process";
import { fileURLToPath } from "node:url";
import desktop from "./src-tauri/tauri.conf.json" with { type: "json" };
import { scriptApi } from "./scripts/scriptApi.ts";

const host = process.env.TAURI_DEV_HOST;
const local = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  plugins: [react(), scriptApi()],
  define: {
    __TFSTUDIO_NODE_BUILTINS__: JSON.stringify(builtinModules),
    "import.meta.env.TFSTUDIO_DESKTOP": true,
  },
  // The console worker starts on Run. Discovering its packages then can
  // rebuild shared chunks and reload the entire development window.
  optimizeDeps: {
    include: ["node-inspect-extracted", "path-browserify-win32"],
  },
  // The generated JavaScript binding imports these modules in the worker.
  resolve: {
    alias: process.env.VITEST ? {} : {
      "node:fs": local("scripts/webview-console/fs.mjs"),
      "node:util": local("scripts/webview-console/util.mjs"),
      "node:crypto": local("scripts/webview-console/crypto.mjs"),
    },
  },

  // Tauri expects a fixed port, and Vite must not hide Rust compiler errors.
  clearScreen: false,
  server: {
    headers: desktop.app.security.headers,
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },

  build: {
    rolldownOptions: { input: [local("index.html"), local("scripts/webview-console/appearance.html")] },
    // Lightning CSS rejects `::picker(select)::-webkit-scrollbar` in src/styles.css.
    cssMinify: false,
  },

  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    coverage: {
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["**/*.test.*", "**/*.d.ts", "src/backend/types/**", "src/test-setup.ts", "**/builtinRiiData.ts"],
      reporter: ["text-summary", ["lcovonly", { projectRoot: fileURLToPath(new URL("../", import.meta.url)) }]],
    },
  },
});
