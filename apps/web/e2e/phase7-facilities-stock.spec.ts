import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 7 facility bookings and stock through the real UI. Uses "Main hall" (phase4-timetable) and
 * Yusuf Karimi (phase4-zmemberships), whose home branch receives the stock that is sold to him.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let hallBranch = "";
let yusufBranch = "";
let yusufUrl = "";
const sku = `E2E-GI-${Date.now().toString(36).toUpperCase()}`;

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  page = await (await browser.newContext()).newPage();
  problems = watchConsole(page, [409]);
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

const pickBranch = async (name: string) => {
  const select = page.getByRole("combobox", { name: "Branch" });
  if (await select.count()) await select.selectOption({ label: name });
};

test("a facility is booked, a double booking is refused, and a cancelled booking stays on record", async () => {
  await page.goto("/programmes");
  hallBranch = (await page
    .getByRole("row", { name: /Kids Karate/ })
    .getByRole("cell")
    .nth(1)
    .textContent())!.trim();
  await page.goto("/bookings");
  await expect(page.getByRole("heading", { level: 1, name: "Bookings" })).toBeVisible();
  await pickBranch(hallBranch);
  await page.getByLabel("Day", { exact: true }).fill("2030-06-15");
  const hall = page.getByRole("region", { name: "Main hall" });
  await expect(hall.getByText("Nothing booked.")).toBeVisible();

  const book = async (title: string, from: string, to: string) => {
    await page.getByRole("button", { name: "New booking" }).click();
    const d = page.getByRole("dialog", { name: "New booking" });
    await d.getByLabel("Facility", { exact: true }).selectOption({ label: "Main hall" });
    await d.getByLabel("What for", { exact: true }).fill(title);
    await d.getByLabel("Date", { exact: true }).fill("2030-06-15");
    await d.getByLabel("From", { exact: true }).fill(from);
    await d.getByLabel("To", { exact: true }).fill(to);
    return d;
  };
  let d = await book("Birthday party", "06:00", "07:00");
  await d.getByRole("button", { name: "Outside hire" }).click();
  await d.getByRole("button", { name: "Book" }).click();
  await expect(d.getByText("Give the customer's name.")).toBeVisible();
  await d.getByLabel("Customer name", { exact: true }).fill("Layla Hassan");
  await d.getByLabel(/^Price/).fill("300");
  await axe();
  await d.getByRole("button", { name: "Book" }).click();
  await expect(d).toBeHidden();
  await expect(hall.getByText("Birthday party")).toBeVisible();
  await expect(hall).toContainText("06:00–07:00");
  await expect(hall).toContainText("Outside hire: Layla Hassan");

  d = await book("Grading", "06:30", "07:30");
  await d.getByRole("button", { name: "Book" }).click();
  await expect(d.getByRole("alert")).toContainText(/already booked/i);
  await d.getByRole("button", { name: "Cancel" }).click();

  await hall.getByRole("button", { name: "Cancel booking" }).click();
  const c = page.getByRole("dialog", { name: "Cancel booking" });
  await c.getByLabel("Reason", { exact: true }).fill("Customer called off");
  await c.getByRole("button", { name: "Cancel booking" }).click();
  await expect(c).toBeHidden();
  await expect(hall.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(hall).toContainText("Customer called off");
  await axe();
});

test("an item is added, stock is received and given out, and the value follows the average cost", async () => {
  await page.goto("/students");
  await page.getByLabel("Search students").fill("Yusuf");
  await page.getByRole("link", { name: /Yusuf Karimi/ }).click();
  await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}$/);
  yusufUrl = page.url();
  yusufBranch = (await page.getByText(/^Registered at /).textContent())!.replace("Registered at ", "").trim();

  await page.goto("/inventory");
  await expect(page.getByRole("heading", { level: 1, name: "Stock" })).toBeVisible();
  await page.getByRole("button", { name: "New item" }).click();
  const item = page.getByRole("dialog", { name: "New item" });
  await item.getByLabel("Name", { exact: true }).fill("Kids gi size 120");
  await item.getByLabel("Item code", { exact: true }).fill(sku);
  await item.getByLabel(/^Selling price/).fill("150.00");
  await item.getByLabel("Warn when stock is at or below", { exact: true }).fill("3");
  await item.getByRole("button", { name: "Add item" }).click();
  await expect(item).toBeHidden();
  await expect(page.getByRole("table", { name: "Catalogue" })).toContainText(sku);

  await pickBranch(yusufBranch);
  for (const [qty, cost] of [
    ["4", "40.00"],
    ["4", "60.00"],
  ] as const) {
    await page.getByRole("button", { name: "Receive stock" }).click();
    const r = page.getByRole("dialog", { name: /^Receive stock at/ });
    await r.getByLabel("Item", { exact: true }).selectOption({ label: `Kids gi size 120 (${sku})` });
    await r.getByLabel("Units received", { exact: true }).fill(qty);
    await r.getByLabel(/^Cost per unit/).fill(cost);
    await r.getByRole("button", { name: "Receive" }).click();
    await expect(r).toBeHidden();
  }
  const stock = page.getByRole("table", { name: "Stock on hand" });
  const row = stock.getByRole("row", { name: /Kids gi size 120/ });
  await expect(row).toContainText("8 each");
  await expect(row).toContainText("50.00");
  await expect(row).toContainText("400.00");

  await page.getByRole("button", { name: "Give out or count" }).click();
  const o = page.getByRole("dialog", { name: "Give out or correct a count" });
  await o.getByLabel("Item", { exact: true }).selectOption({ label: "Kids gi size 120 (8 on hand)" });
  await o.getByLabel("Units given out", { exact: true }).fill("1");
  await o.getByLabel("Reason", { exact: true }).fill("Prize for the grading");
  await o.getByRole("button", { name: "Save" }).click();
  await expect(o).toBeHidden();
  await expect(row).toContainText("7 each");
  await expect(row).toContainText("350.00");
  await expect(page.getByRole("table", { name: "Stock movements" })).toContainText("Prize for the grading");
  await axe();
});

test("an item is sold to a student and invoiced", async () => {
  await page.goto(yusufUrl);
  const account = page.getByRole("region", { name: "Account" });
  await account.getByRole("button", { name: "Sell from stock" }).click();
  const s = page.getByRole("dialog", { name: "Sell from stock" });
  await s.getByLabel("Item", { exact: true }).selectOption({ label: "Kids gi size 120 (7 in stock)" });
  await s.getByLabel("Quantity", { exact: true }).fill("20");
  await s.getByRole("button", { name: "Sell and invoice" }).click();
  await expect(s.getByText("Only 7 in stock.")).toBeVisible();
  await s.getByLabel("Quantity", { exact: true }).fill("2");
  await s.getByRole("button", { name: "Sell and invoice" }).click();
  await expect(s).toBeHidden();
  await expect(page.getByText("Sold and invoiced")).toBeVisible();

  await page.goto("/inventory");
  await pickBranch(yusufBranch);
  const row = page
    .getByRole("table", { name: "Stock on hand" })
    .getByRole("row", { name: /Kids gi size 120/ });
  await expect(row).toContainText("5 each");
  await expect(page.getByRole("table", { name: "Stock movements" })).toContainText("Sold");
});

test("bookings and stock fit a phone screen", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["/bookings", "/inventory"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});
