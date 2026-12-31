// Rebuild the web and native exports from the editable SVGs in design/assets/logo.
// npm run ios:assets also puts the icon and launch layers in the Xcode asset catalog.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const file = (name) => new URL(`../${name}`, import.meta.url);
const design = (name) => file(`design/assets/logo/${name}`);
const catalog = (name) => file(`ios/App/App/Assets.xcassets/${name}`);
const app = readFileSync(design("app-icon.svg"));
const mark = readFileSync(design("meetspan-mark.svg"));
const favicon = readFileSync(design("favicon.svg"));
const png = (image) => image.png({ compressionLevel: 9 }).toBuffer();

mkdirSync(file("resources/"), { recursive: true });
copyFileSync(design("meetspan-mark.svg"), file("src/assets/meetspan-mark.svg"));
copyFileSync(design("meetspan-mark-dark.svg"), file("src/assets/meetspan-mark-dark.svg"));
copyFileSync(design("meetspan-mark.svg"), design("logo.svg"));
writeFileSync(design("favicon-32.png"), await png(sharp(favicon).resize(32)));
writeFileSync(design("apple-touch-icon.png"), await png(sharp(app).resize(180).removeAlpha()));
for (const asset of ["logo.svg", "favicon.svg", "favicon-32.png", "apple-touch-icon.png"]) {
  copyFileSync(design(asset), file(`public/${asset}`));
}
writeFileSync(file("public/email-logo.png"), await png(sharp(mark).resize(96).flatten({ background: "#fff" })));

// Keep the full square opaque. iOS applies its own corner mask.
writeFileSync(file("resources/icon-only.png"), await png(sharp(app).removeAlpha()));

// Render the same artwork in separate layers for the launch storyboard.
// Hiding the paper sky reveals the night gradient underneath.
const calendar = (size) => sharp(app, { svg: { stylesheet: "#backdrop { display: none }" } }).resize(size);
function background(size, dark = false) {
  const stylesheet = "#calendar { display: none }" + (dark ? " #sky { display: none } #glow { opacity: .5 }" : "");
  return sharp(app, { svg: { stylesheet } }).resize(size).removeAlpha();
}

writeFileSync(file("resources/icon-foreground.png"), await png(calendar(1024)));
writeFileSync(file("resources/icon-background.png"), await png(background(1024)));
const launchMark = await png(calendar(624));
for (const dark of [false, true]) {
  const base = await png(background(2732, dark));
  const splash = await png(sharp(base).composite([{ input: launchMark, gravity: "centre" }]));
  writeFileSync(file(dark ? "resources/splash-dark.png" : "resources/splash.png"), await png(sharp(splash).removeAlpha()));
}

if (process.argv.includes("--ios")) {
  copyFileSync(file("resources/icon-only.png"), catalog("AppIcon.appiconset/AppIcon-512@2x.png"));
  copyFileSync(file("resources/icon-foreground.png"), catalog("LaunchMark.imageset/mark.png"));
  // Only the mark needs full resolution. Stretch a small texture behind it.
  writeFileSync(catalog("Splash.imageset/light.png"), await png(background(256)));
  writeFileSync(catalog("Splash.imageset/dark.png"), await png(background(256, true)));
}
