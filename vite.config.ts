import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

// Hashes never reach the server. Let the browser start downloading the screen
// named by a direct link while the app itself is still in flight.
function routePreloads(): Plugin {
  return {
    name: "meetspan-route-preloads",
    apply: (_, env) => env.command === "build" && env.mode !== "ios",
    transformIndexHtml(_, { bundle }) {
      if (!bundle) return;
      const dependencies = (file: string, seen = new Set<string>()) => {
        const chunk = bundle[file];
        if (chunk?.type === "chunk" && !seen.has(file)) {
          seen.add(file);
          for (const child of chunk.imports) dependencies(child, seen);
        }
        return seen;
      };
      const routes = new Map([["Participate", "p"], ["Organizer", "o"], ["Create", "new"], ["Settings", "settings"]]);
      const initial = new Set<string>();
      const paths: Record<string, string[]> = {};
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === "chunk" && chunk.isEntry) dependencies(chunk.fileName, initial);
      }
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk" || !chunk.isDynamicEntry) continue;
        const route = routes.get(chunk.name);
        if (route) paths[route] = [...dependencies(chunk.fileName)].filter(file => !initial.has(file));
      }
      // Only generated asset URLs go into href. Never interpolate a link's ID or query.
      return [{
        tag: "script",
        injectTo: "head",
        children: `(() => {
          const route = location.hash.slice(2).split(/[/?]/, 1)[0];
          const files = ${JSON.stringify(paths)}[route];
          if (!Array.isArray(files)) return;
          const base = document.querySelector('script[type="module"][src]').src;
          for (const file of files) {
            const link = document.createElement('link');
            link.rel = 'modulepreload';
            link.crossOrigin = 'anonymous';
            link.href = new URL('../' + file, base);
            document.head.append(link);
          }
        })();`,
      }];
    },
  };
}

// base: "./" makes all asset URLs relative, so the app works on any
// GitHub Pages path (https://<user>.github.io/<repo>/) without hardcoding it.
export default defineConfig({
  base: "./",
  plugins: [react(), routePreloads()],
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
