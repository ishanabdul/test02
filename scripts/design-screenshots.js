// Screenshots design prototypes at desktop/tablet/mobile; reports console errors and horizontal overflow.
// usage: node scripts/design-screenshots.js design/screenshots design/screens/*.html design/index.html
const { chromium } = require("playwright");
const path = require("path");
(async () => {
  const [out, ...files] = process.argv.slice(2);
  const browser = await chromium.launch();
  const sizes = { desktop: [1440, 900], tablet: [834, 1112], mobile: [390, 844] };
  for (const f of files) {
    for (const [name, [w, h]] of Object.entries(sizes)) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const errs = [];
      page.on("console", (m) => {
        if (m.type() === "error") errs.push(m.text());
      });
      page.on("pageerror", (e) => errs.push(e.message));
      await page.goto("file://" + path.resolve(f));
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      const base = path.basename(f, ".html");
      await page.screenshot({
        path: `${out}/${base}-${name}.png`,
        fullPage: name !== "desktop" ? false : true,
      });
      console.log(`${base} ${name}: overflowX=${overflow}px errors=${errs.length ? errs.join(" | ") : 0}`);
      await page.close();
    }
  }
  await browser.close();
})();
