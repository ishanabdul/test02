// Copies the design system from design/ (single source of truth) into the React packages.
//   node scripts/sync-design-assets.mjs          write the copies
//   node scripts/sync-design-assets.mjs --check  fail if any copy is out of date (CI)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

const files = [
  {
    from: "design/tokens.css",
    to: "packages/ui/src/styles/tokens.css",
    transform: (s) =>
      s.replace('url("assets/inter-latin-wght-normal.woff2")', 'url("/fonts/inter-latin-wght-normal.woff2")'),
  },
  { from: "design/components.css", to: "packages/ui/src/styles/components.css" },
  { from: "design/assets/icons.svg", to: "apps/web/public/icons.svg" },
  {
    from: "design/assets/inter-latin-wght-normal.woff2",
    to: "apps/web/public/fonts/inter-latin-wght-normal.woff2",
    binary: true,
  },
  { from: "design/assets/INTER-LICENSE.txt", to: "apps/web/public/fonts/INTER-LICENSE.txt" },
  { from: "design/assets/LUCIDE-LICENSE.txt", to: "apps/web/public/LUCIDE-LICENSE.txt" },
];

const header = (from) =>
  `/* GENERATED from ${from} by scripts/sync-design-assets.mjs. Edit the source, not this file. */\n`;
let stale = 0;
for (const f of files) {
  const src = readFileSync(join(root, f.from));
  let out;
  if (f.binary) out = src;
  else {
    const text = (f.transform ?? ((s) => s))(src.toString("utf8"));
    out = Buffer.from(f.to.endsWith(".css") ? header(f.from) + text : text);
  }
  const dest = join(root, f.to);
  const same = existsSync(dest) && Buffer.compare(readFileSync(dest), out) === 0;
  if (check) {
    if (!same) {
      console.error(`out of date: ${f.to} (run node scripts/sync-design-assets.mjs)`);
      stale++;
    }
  } else if (!same) {
    writeFileSync(dest, out);
    console.log(`wrote ${f.to}`);
  }
}
if (stale) process.exit(1);
