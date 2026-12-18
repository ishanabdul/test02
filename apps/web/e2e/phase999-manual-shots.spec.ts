import { expect, test, type Browser, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { OWNER_PASSWORD, ownerSeed, signIn } from "./helpers";

/**
 * Screenshots for the user manual (Phase 12). Runs only when MANUAL_SHOTS names an output folder,
 * last in the suite, so the screens show the records the earlier flows created.
 *   MANUAL_SHOTS=/tmp/shots pnpm test:e2e
 */
const out = process.env.MANUAL_SHOTS;
test.skip(!out, "set MANUAL_SHOTS to take manual screenshots");
test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

let page: Page;

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  mkdirSync(out!, { recursive: true });
  page = await (
    await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  ).newPage();
  await signIn(page, ownerSeed().email, OWNER_PASSWORD);
  await expect(
    page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening),/ }),
  ).toBeVisible();
});
test.afterAll(async () => {
  await page.context().close();
});

async function shot(name: string, path?: string) {
  if (path) await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${out}/${name}.png` });
}

/** First link on a list page that opens a record (an id after the prefix). */
async function firstRecord(listPath: string, prefix: string): Promise<string> {
  await page.goto(listPath);
  const re = new RegExp(`^${prefix}[0-9a-f-]{36}`);
  let href: string | undefined;
  await expect
    .poll(
      async () => {
        const hrefs = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href") ?? ""));
        href = hrefs.find((h) => re.test(h));
        return Boolean(href);
      },
      { message: `a record link under ${listPath}`, timeout: 10_000 },
    )
    .toBe(true);
  return href!;
}

test("manual screenshots", async () => {
  await shot("01-overview", "/");
  await shot("02-students", "/students");
  await shot("03-student-new", "/students/new");
  await shot("04-student-profile", await firstRecord("/students", "/students/"));
  await shot("05-programmes", "/programmes");
  await shot("06-classes", "/classes");
  await shot("07-timetable", "/timetable");
  await shot("08-membership-plans", "/membership-plans");
  await shot("09-finance", "/finance");
  await shot("10-finance-settings", "/finance/settings");
  const studentWithInvoice = await firstRecord("/finance", "/invoices/");
  await shot("11-invoice", studentWithInvoice);
  await shot("12-payroll", "/payroll");
  await shot("13-payroll-run", await firstRecord("/payroll", "/payroll/"));
  await shot("14-bookings", "/bookings");
  await shot("15-stock", "/inventory");
  await shot("16-messages", "/messages");
  await shot("17-imports", "/imports");
  await shot("18-import-detail", await firstRecord("/imports", "/imports/"));
  await shot("19-attendance-reviews", "/attendance-reviews");
  // A class register, from the timetable's first session link.
  await shot("20-register", await firstRecord("/timetable", "/sessions/"));
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("21-register-phone");
});
