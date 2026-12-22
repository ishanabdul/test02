import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 5 finance through the real UI. Runs after phase4-zmemberships.spec.ts, which sells Yusuf Karimi
 * a "Monthly" membership (AED 350.50 + AED 100.00 registration). Default settings: not VAT registered,
 * 7 days to pay, 10% discount limit. FIN-001..008.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let studentUrl = "";
let invoiceUrl = "";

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

const axe = async () => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
};

test("a membership is invoiced from the student's profile", async () => {
  await page.goto("/students");
  await page.getByLabel("Search students").fill("Yusuf");
  await page.getByRole("link", { name: /Yusuf Karimi/ }).click();
  await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}$/);
  studentUrl = page.url();
  const account = page.getByRole("region", { name: "Account" });
  await expect(account.getByRole("table", { name: "Invoices" })).toContainText("No invoices yet.");

  const waiting = account.getByRole("list", { name: "Memberships not invoiced" });
  await expect(waiting.getByRole("listitem")).toHaveCount(1);
  await waiting.getByRole("button", { name: "Create invoice for Monthly" }).click();
  const d = page.getByRole("dialog", { name: "Invoice Monthly" });
  // A discount needs a reason.
  await d.getByLabel("Discount (optional)", { exact: true }).fill("10");
  await d.getByRole("button", { name: "Create invoice" }).click();
  await expect(d.getByText("Give a reason for the discount.")).toBeVisible();
  await d.getByLabel("Discount (optional)", { exact: true }).fill("");
  await d.getByRole("button", { name: "Create invoice" }).click();
  await expect(d).toBeHidden();

  await expect(account.getByRole("list", { name: "Memberships not invoiced" })).toBeHidden();
  const row = account.getByRole("table", { name: "Invoices" }).getByRole("row").nth(1);
  await expect(row).toContainText(/INV-.+-\d{4}-00001/);
  await expect(row).toContainText("AED 450.50");
  await expect(row).toContainText("Unpaid");
  await expect(account.getByLabel("Balance")).toContainText("AED 450.50");
  await axe();
});

test("a payment is recorded, and the extra becomes credit", async () => {
  const account = page.getByRole("region", { name: "Account" });
  await account.getByRole("button", { name: "Record payment" }).click();
  const d = page.getByRole("dialog", { name: "Record payment" });
  await d.getByLabel("Amount", { exact: true }).fill("500");
  await d.getByLabel("Paid by", { exact: true }).selectOption({ label: "Card" });
  await d.getByRole("button", { name: "Record payment" }).click();
  await expect(d).toBeHidden();

  const row = account.getByRole("table", { name: "Invoices" }).getByRole("row").nth(1);
  await expect(row).toContainText("Paid");
  const payment = account.getByRole("list", { name: "Payments" }).getByRole("listitem").first();
  await expect(payment).toContainText("AED 500.00");
  await expect(payment).toContainText("Card");
  await expect(payment).toContainText("AED 49.50 credit left");
  await expect(account.getByLabel("Balance")).toContainText("Credit");
  await expect(account.getByLabel("Balance")).toContainText("AED 49.50");
  await axe();
});

test("the invoice page shows lines, totals and the payment", async () => {
  const account = page.getByRole("region", { name: "Account" });
  await account.getByRole("table", { name: "Invoices" }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  invoiceUrl = page.url();
  const inv = page.getByRole("region", { name: "Invoice" });
  await expect(inv).toContainText("Yusuf Karimi");
  await expect(inv).toContainText("Monthly");
  await expect(inv).toContainText("Registration fee");
  await expect(inv).toContainText("AED 450.50");
  await expect(page.getByRole("list", { name: "Payments on this invoice" })).toContainText("AED 450.50");
  // Not VAT registered by default, so it is not a tax invoice.
  await expect(inv).not.toContainText("Tax invoice");
  // A paid invoice cannot be voided from here.
  await expect(page.getByRole("button", { name: "Void" })).toBeHidden();
  await axe();
});

test("a refund is requested and waits for someone else to approve it", async () => {
  await page.goto(studentUrl);
  const account = page.getByRole("region", { name: "Account" });
  const payment = account.getByRole("list", { name: "Payments" }).getByRole("listitem").first();
  await payment.getByRole("button", { name: /^Refund RCT-/ }).click();
  const d = page.getByRole("dialog", { name: /^Refund from RCT-/ });
  await d.getByLabel("Amount", { exact: true }).fill("49.50");
  await d.getByLabel("Reason", { exact: true }).fill("Overpaid at the desk");
  await d.getByRole("button", { name: /Request refund/ }).click();
  await expect(d).toBeHidden();
  const refund = account.getByRole("list", { name: "Refunds" }).getByRole("listitem").first();
  await expect(refund).toContainText("AED 49.50");
  await expect(refund).toContainText("Waiting for approval");

  await page.goto("/finance");
  await page.getByRole("button", { name: "Refunds" }).click();
  const item = page.getByRole("list", { name: "Refunds" }).getByRole("listitem").first();
  await expect(item).toContainText("Overpaid at the desk");
  await expect(item).toContainText("Someone else must approve your request");
  await expect(item.getByRole("button", { name: /Approve and pay/ })).toHaveCount(0);
  await axe();
});

test("an expense is recorded and shows in the finance overview", async () => {
  await page.goto("/finance");
  await page.getByRole("button", { name: "Expenses" }).click();
  await page.getByRole("button", { name: "Record expense" }).click();
  const d = page.getByRole("dialog", { name: "Record expense" });
  await d.getByLabel("What it was for", { exact: true }).fill("Mats cleaning");
  await d.getByLabel("Type", { exact: true }).selectOption({ label: "Other expenses" });
  await d.getByLabel("Amount", { exact: true }).fill("120");
  await d.getByRole("button", { name: "Record expense" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByRole("table", { name: "Expenses" })).toContainText("Mats cleaning");
  await axe();

  await page.getByRole("button", { name: "Overview" }).click();
  const figures = page.getByRole("region", { name: "Figures in AED" });
  await expect(figures).toContainText("AED 500.00");
  await expect(figures.getByRole("list", { name: "Expenses" })).toContainText("AED 120.00");
  const income = figures.getByRole("list", { name: "Income" });
  await expect(income).toContainText("Membership fees");
  await expect(income).toContainText("AED 350.50");
  await expect(income).toContainText("Registration fees");
  await expect(income).toContainText("AED 100.00");
  await axe();

  await page.goto("/");
  const money = page.getByRole("region", { name: "Money" });
  await expect(money.getByText("Received this month")).toBeVisible();
  await expect(money).toContainText("AED 500.00");
});

test("finance settings show the invoice rules, accounts and months", async () => {
  await page.goto("/finance/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Finance settings" })).toBeVisible();
  await expect(page.getByLabel("Days to pay an invoice")).toHaveValue("7");
  await page.getByLabel("Days to pay an invoice").fill("10");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Finance settings saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Days to pay an invoice")).toHaveValue("10");

  const accounts = page.getByRole("table", { name: "Accounts" });
  await expect(accounts).toContainText("Membership fees");
  await expect(page.getByRole("list", { name: "Months" }).getByRole("listitem").first()).toContainText(
    "Open",
  );
  await axe();
});

test("finance screens fit a phone", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["/finance", "/finance/settings", invoiceUrl, studentUrl]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});
