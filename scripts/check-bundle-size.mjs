// Measure the files Vite actually ships, including entry dependencies. Splitting
// a large module into eagerly preloaded chunks should not hide a regression.
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url);
const assets = new URL("assets/", dist);
const html = readFileSync(new URL("index.html", dist), "utf8");
const initial = new Set();
for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
  if (!/\b(?:type="module"|rel="modulepreload")/.test(tag)) continue;
  const src = tag.match(/\b(?:src|href)="([^"]+\.js)"/)?.[1];
  // The public-page generator rewrites Vite's ./assets/... to /assets/...
  // for nested language routes. Both refer to files under dist.
  if (src) initial.add(new URL(src.replace(/^\/assets\//, "assets/"), dist).href);
}
if (!initial.size) throw new Error("No module scripts found in dist/index.html");

const files = readdirSync(assets).filter((name) => name.endsWith(".js")).map((name) => {
  const url = new URL(name, assets);
  const content = readFileSync(url);
  return { name, bytes: content.length, gzip: gzipSync(content).length, initial: initial.has(url.href) };
});
const startup = files.filter((file) => file.initial);
if (startup.length !== initial.size) throw new Error("An initial script is missing from dist/assets");
const gzipBytes = startup.reduce((n, file) => n + file.gzip, 0);
const largest = files.reduce((a, b) => (a.bytes >= b.bytes ? a : b));
const kb = (n) => (n / 1000).toFixed(1) + " kB";
console.log("Initial JS (gzip)", kb(gzipBytes), startup.map((file) => file.name).join(", "));
console.log("Largest JS file (uncompressed)", kb(largest.bytes), largest.name);

// Local performance targets. These do not change Vite's build warnings.
if (gzipBytes > 200_000 || largest.bytes > 500_000) {
  console.error("Keep initial JS under 200 kB gzip and each script under 500 kB uncompressed.");
  process.exitCode = 1;
}
