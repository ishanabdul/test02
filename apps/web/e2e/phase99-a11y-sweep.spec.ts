import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 10 accessibility sweep (UX-, NFR-): every main screen, signed in as the owner, on a desktop
 * and on a phone, checked with axe against WCAG 2.2 AA. Runs last so the screens hold data from the
 * earlier specs rather than only empty states.
 */
test.describe.configure({ mode: "serial" });
// 21 screens, each loaded and scanned: well past the default 30-second limit per test.
test.setTimeout(180_000);

const PAGES = [
  "/",
  "/students",
  "/students/new",
  "/timetable",
  "/classes",
  "/programmes",
  "/activities",
  "/membership-plans",
  "/attendance-reviews",
  "/finance",
  "/finance/settings",
  "/payroll",
  "/staff",
  "/bookings",
  "/inventory",
  "/messages",
  "/imports",
  "/branches",
  "/users",
  "/roles",
  "/audit",
];

let page: Page;
let problems: string[];

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  page = await (await browser.newContext()).newPage();
  problems = watchConsole(page);
  await signIn(page, ownerSeed().email, OWNER_PASSWORD);
  await expect(
    page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening),/ }),
  ).toBeVisible();
});
test.afterAll(async () => {
  await page.context().close();
});
test.afterEach(() => {
  expect(problems, "console errors").toEqual([]);
});

async function sweep(width: number, height: number) {
  await page.setViewportSize({ width, height });
  const found: string[] = [];
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    const r = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    for (const v of r.violations)
      found.push(`${path} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    if (width < 500) await expectNoHorizontalOverflow(page);
  }
  expect(found).toEqual([]);
}

test("every main screen passes WCAG 2.2 AA checks on a desktop", async () => {
  await sweep(1280, 800);
});

test("every main screen passes WCAG 2.2 AA checks on a phone and fits the screen", async () => {
  await sweep(390, 844);
});
