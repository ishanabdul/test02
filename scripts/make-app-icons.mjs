// Draws the home-screen app icons from the belt mark (apps/web/src/components/brand.tsx) on the
// sidebar indigo. Re-run after the logo changes:  node scripts/make-app-icons.mjs
// Writes apps/web/app/icon.svg (browser tab), apps/web/app/apple-icon.png (iPhone home screen) and
// apps/web/public/icons/*.png (Android/desktop install). The mark sits inside the central 60%, so
// the same art is safe for "maskable" icons that platforms crop to a circle or squircle.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const web = resolve(root, "apps/web");
// Playwright is a dependency of the web app (its e2e tests), so load it from there.
const { chromium } = createRequire(resolve(web, "package.json"))("@playwright/test");
// Token values (packages/ui/src/styles/tokens.css): --indigo-900, --red-600, --red-700, --belt-tip, --straw-400.
const BG = "#18203a";
const RED = "#b3222a";
const KNOT = "#931b22";
const TIP = "#05070c";
const TAPE = "#cdb57a";

const mark = `
  <rect x="0" y="9" width="32" height="7" fill="${RED}"/>
  <g transform="rotate(16 16 15)">
    <rect x="11.5" y="13" width="5" height="17" fill="${RED}"/>
    <rect x="11.5" y="25" width="5" height="5" fill="${TIP}"/>
    <rect x="11.5" y="26.5" width="5" height="1.2" fill="${TAPE}"/>
  </g>
  <g transform="rotate(-14 16 15)"><rect x="15.5" y="13" width="5" height="16" fill="${RED}"/></g>
  <rect x="11" y="7" width="10" height="11" rx="1.5" fill="${KNOT}"/>`;

/** Square icon: indigo field, mark scaled to `share` of the side and centred. */
const icon = (share, radius = 0) => {
  const s = 32 * share;
  const o = (100 - s) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="${radius}" fill="${BG}"/>
  <svg x="${o}" y="${o - s * 0.08}" width="${s}" height="${s}" viewBox="0 0 32 32">${mark}</svg>
</svg>`;
};

writeFileSync(resolve(web, "app/icon.svg"), icon(2.6, 18) + "\n");

mkdirSync(resolve(web, "public/icons"), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
const png = async (svg, size, file) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  await page.screenshot({ path: file, omitBackground: false });
};
await png(icon(1.9), 192, resolve(web, "public/icons/icon-192.png"));
await png(icon(1.9), 512, resolve(web, "public/icons/icon-512.png"));
await png(icon(1.7), 512, resolve(web, "public/icons/icon-maskable-512.png"));
await png(icon(1.9), 180, resolve(web, "app/apple-icon.png"));
await browser.close();
console.log("app icons written");
