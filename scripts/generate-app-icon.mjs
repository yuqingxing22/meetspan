// Builds the iOS app icon and launch-screen sources from the MeetSpan mark
// (src/assets/meetspan-mark.svg), then `npm run ios:assets` turns them into
// every size Xcode needs. Run again only if the logo changes:
//
//   node scripts/generate-app-icon.mjs && npm run ios:assets
//
// The icon is the white mark on the brand indigo, with a faint dawn glow in
// one corner (the app's "daylight" look). The App Store wants a square PNG
// with no transparency and no rounded corners; iOS rounds them itself.
import { copyFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import sharp from "sharp";

const mark = readFileSync(new URL("../src/assets/meetspan-mark.svg", import.meta.url), "utf8");
const paths = [...mark.matchAll(/<path fill="(#[0-9A-Fa-f]+)" d="([^"]+)"\/>/g)].map((m) => ({
  fill: m[1].toUpperCase(),
  d: m[2],
}));
// The first path is the logo file's white square; the rest are the mark
// (indigo) and the two "lens" cut-outs (white).
const shapes = paths.slice(1);
const solid = shapes.filter((p) => p.fill === "#4F46E5").map((p) => `<path fill="#fff" d="${p.d}"/>`).join("");
const holes = shapes.filter((p) => p.fill !== "#4F46E5").map((p) => `<path fill="#000" d="${p.d}"/>`).join("");

/** The mark, white, centred on a square of `size`, taking `scale` of its width. */
function markLayer(size, scale, fill = "#ffffff") {
  // The mark sits in a 560-unit box whose corner is at (232, 233) in the logo file.
  const k = (size * scale) / 560;
  const off = (size - 560 * k) / 2;
  return `
    <mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${size}" height="${size}">
      <g transform="translate(${off - 232 * k} ${off - 233 * k}) scale(${k})">${solid}${holes}</g>
    </mask>
    <rect width="${size}" height="${size}" fill="${fill}" mask="url(#m)"/>`;
}

function background(size, { dark = false } = {}) {
  const a = dark ? "#2b2a78" : "#5b54ee";
  const b = dark ? "#16153f" : "#4338ca";
  return `
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/>
      </linearGradient>
      <radialGradient id="dawn" cx="0.12" cy="0.08" r="0.75">
        <stop offset="0" stop-color="#f6a67a" stop-opacity="${dark ? 0.28 : 0.42}"/>
        <stop offset="1" stop-color="#f6a67a" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${size}" height="${size}" fill="url(#g)"/>
    <rect width="${size}" height="${size}" fill="url(#dawn)"/>`;
}

const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`;

mkdirSync(new URL("../resources/", import.meta.url), { recursive: true });
const out = (name) => new URL(`../resources/${name}`, import.meta.url);

// The launch mark needs sharp edges. The gradient behind it only needs a
// small texture regardless of screen scale. Keep the original artwork in
// resources/ for other targets, outside the compiled iOS asset catalog.
if (process.argv.includes("--ios")) {
  const catalog = (name) => new URL(`../ios/App/App/Assets.xcassets/${name}`, import.meta.url);
  copyFileSync(out("icon-only.png"), catalog("AppIcon.appiconset/AppIcon-512@2x.png"));
  copyFileSync(out("icon-foreground.png"), catalog("LaunchMark.imageset/mark.png"));
  for (const mode of ["light", "dark"]) {
    const size = 256;
    const source = svg(size, background(size, { dark: mode === "dark" }));
    const png = await sharp(Buffer.from(source)).removeAlpha().png().toBuffer();
    writeFileSync(catalog(`Splash.imageset/${mode}.png`), png);
  }
  process.exit(0);
}

const jobs = [
  ["icon-only.png", svg(1024, background(1024) + markLayer(1024, 0.62))],
  ["icon-foreground.png", svg(1024, markLayer(1024, 0.5))],
  ["icon-background.png", svg(1024, background(1024))],
  ["splash.png", svg(2732, background(2732) + markLayer(2732, 0.16))],
  ["splash-dark.png", svg(2732, background(2732, { dark: true }) + markLayer(2732, 0.16))],
];
for (const [name, source] of jobs) {
  const png = await sharp(Buffer.from(source)).png().toBuffer();
  // No alpha channel: the App Store rejects icons with transparency.
  const flat = name.includes("foreground") ? png : await sharp(png).flatten({ background: "#4f46e5" }).png().toBuffer();
  writeFileSync(out(name), flat);
  console.log("wrote", `resources/${name}`);
}
