import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import process from "node:process";
import { fileURLToPath } from "node:url";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],

  // Tauri expects a fixed port, and Vite must not hide Rust compiler errors.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },

  build: {
    // lightningcss, the default minifier, rejects `::picker(select):popover-open`
    // in styles/global.css. The stylesheet is small, so it ships unminified.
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
