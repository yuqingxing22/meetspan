import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// base: "./" makes all asset URLs relative, so the app works on any
// GitHub Pages path (https://<user>.github.io/<repo>/) without hardcoding it.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Keep stable dependencies cached independently of screen and copy edits.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler|@remix-run)\//.test(id)) return "react";
          if (id.includes("/node_modules/luxon/")) return "luxon";
          if (id.includes("/node_modules/@firebase/auth/")) return "auth";
        },
      },
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "mailer/src/**/*.test.ts"],
  },
});
