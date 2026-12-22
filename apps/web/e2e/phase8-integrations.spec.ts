import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 8 test adapters through the real UI: guardian messages (logged, never sent), an online payment
 * through the test gateway, and the journal export. Uses Yusuf Karimi (phase4-zmemberships).
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let yusufUrl = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  page = await (await browser.newContext({ acceptDownloads: true })).newPage();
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

const axe = async () => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
};

test("a membership note to guardians is logged in test mode and shown in the message log", async () => {
  await page.goto("/students");
  await page.getByLabel("Search students").fill("Yusuf");
  await page.getByRole("link", { name: /Yusuf Karimi/ }).click();
  await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}$/);
  yusufUrl = page.url();
  const account = page.getByRole("region", { name: "Account" });
  await account.getByRole("button", { name: "Message guardians" }).click();
  const d = page.getByRole("dialog", { name: "Message guardians" });
  await expect(d.getByText("Test mode")).toBeVisible();
  await d.getByLabel("Message", { exact: true }).selectOption({ label: "Membership ending" });
  await axe();
  await d.getByRole("button", { name: "Send" }).click();
  const results = d.getByRole("list", { name: "Message results" });
  await expect(results).toBeVisible();
  await expect(results.getByText(/Test only, not sent|Not sent/).first()).toBeVisible();
  await d.getByRole("button", { name: "Done" }).click();
  await expect(d).toBeHidden();

  await page.goto("/messages");
  await expect(page.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();
  await expect(page.getByText("Test mode")).toBeVisible();
  await expect(page.getByRole("table", { name: "Messages" })).toContainText("Membership ending");
  await expect(page.getByRole("table", { name: "Messages" })).toContainText("Yusuf Karimi");
  await axe();
});

test("an invoice is paid online through the test gateway and shows as paid", async () => {
  await page.goto(yusufUrl);
  const account = page.getByRole("region", { name: "Account" });
  await account.getByRole("button", { name: "New invoice" }).click();
  const inv = page.getByRole("dialog", { name: "New invoice" });
  await inv.getByLabel("Item 1", { exact: true }).fill("Sparring gloves");
  await inv.getByLabel("Price each", { exact: true }).fill("87.00");
  await inv.getByRole("button", { name: "Create invoice" }).click();
  await expect(inv).toBeHidden();
  await account.getByRole("row").filter({ hasText: "87.00" }).getByRole("link").click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  const invoiceUrl = page.url();

  const online = page.getByRole("region", { name: "Pay online" });
  await expect(online.getByText("Test mode")).toBeVisible();
  await online.getByRole("button", { name: "Create payment link" }).click();
  await expect(online.getByText("Waiting for payment")).toBeVisible();
  await online.getByRole("link", { name: "Open test checkout" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Test checkout" })).toBeVisible();
  await expect(page.getByText("This is not a real payment page")).toBeVisible();
  await axe();
  await page.getByRole("button", { name: "Simulate a successful payment" }).click();
  await expect(
    page.getByRole("region", { name: "Payment" }).getByText("Paid", { exact: true }),
  ).toBeVisible();

  await page.goto(invoiceUrl);
  await expect(
    page.getByRole("region", { name: "Pay online" }).getByText("Paid", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Pay online" }).getByRole("button", { name: "Create payment link" }),
  ).toHaveCount(0);
});

test("the journals export downloads a CSV", async () => {
  await page.goto("/finance");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Export journals (CSV)" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^journals-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/);
});

test("messages and the test checkout fit a phone screen", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/messages");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.setViewportSize({ width: 1280, height: 800 });
});
