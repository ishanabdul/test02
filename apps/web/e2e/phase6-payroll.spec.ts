import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 6 staff pay, leave and payroll through the real UI. Uses "Omar Coach", hired in
 * phase4-timetable.spec.ts. Approval needs a second person, so this checks the waiting state.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let staffUrl = "";
let runUrl = "";
const month = new Date().toISOString().slice(0, 7);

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

test("pay rates are added on the staff page", async () => {
  await page.goto("/staff");
  await page.getByRole("link", { name: "Omar Coach" }).click();
  await expect(page).toHaveURL(/\/staff\/[0-9a-f-]{36}$/);
  staffUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: /Omar Coach/ })).toBeVisible();
  const pay = page.getByRole("region", { name: "Pay" });
  await expect(pay.getByText("No pay rate yet")).toBeVisible();

  for (const [kind, amount] of [
    ["Monthly salary", "4500"],
    ["Per class taught", "50"],
  ] as const) {
    await pay.getByRole("button", { name: "Add pay rate" }).click();
    const d = page.getByRole("dialog", { name: "Add pay rate" });
    await d.getByLabel("How they are paid", { exact: true }).selectOption({ label: kind });
    await d.getByLabel("Amount", { exact: true }).fill(amount);
    await d.getByLabel("From", { exact: true }).fill(`${month}-01`);
    await d.getByRole("button", { name: "Add pay rate" }).click();
    await expect(d).toBeHidden();
  }
  const rates = pay.getByRole("list", { name: "Pay rates" });
  await expect(rates).toContainText("AED 4,500.00");
  await expect(rates).toContainText("AED 50.00");
  await axe();
});

test("leave is requested and waits for someone else", async () => {
  const leave = page.getByRole("region", { name: "Leave" });
  await leave.getByRole("button", { name: "Request leave" }).click();
  const d = page.getByRole("dialog", { name: "Request leave" });
  await d.getByLabel("Kind of leave", { exact: true }).selectOption({ label: "Sick leave" });
  await d.getByLabel("Reason (optional)", { exact: true }).fill("Flu");
  await d.getByRole("button", { name: "Request leave" }).click();
  await expect(d).toBeHidden();
  const item = leave.getByRole("list", { name: "Leave" }).getByRole("listitem").first();
  await expect(item).toContainText("Sick leave");
  await expect(item).toContainText("Waiting");
  await expect(item).toContainText("Someone else must decide");
  await axe();
});

test("a payroll is started, a line added and sent for approval", async () => {
  await page.goto("/payroll");
  await expect(page.getByRole("heading", { level: 1, name: "Payroll" })).toBeVisible();
  await page.getByRole("button", { name: "Start payroll" }).click();
  const d = page.getByRole("dialog", { name: "Start payroll" });
  await d.getByLabel("Month", { exact: true }).fill(month);
  await d.getByRole("button", { name: "Start payroll" }).click();
  await expect(page).toHaveURL(/\/payroll\/[0-9a-f-]{36}$/);
  runUrl = page.url();
  const omar = page.getByRole("region", { name: "Omar Coach" });
  await expect(omar.getByRole("table")).toContainText("Salary");
  await axe();

  await page.getByRole("button", { name: "Add line" }).click();
  const line = page.getByRole("dialog", { name: "Add a pay line" });
  await line.getByLabel("Person", { exact: true }).selectOption({ label: "Omar Coach" });
  await line.getByLabel("What it is for", { exact: true }).fill("Transport");
  await line.getByLabel("Amount each", { exact: true }).fill("200");
  await line.getByRole("button", { name: "Add line" }).click();
  await expect(line).toBeHidden();
  await expect(omar.getByRole("table")).toContainText("Transport");
  await expect(omar.getByRole("table")).toContainText("AED 200.00");

  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Waiting for approval");
  await expect(page.getByText("Someone else must approve a payroll you sent")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await axe();
});

test("the payslip shows earnings and is marked as a draft until finalised", async () => {
  await page.getByRole("link", { name: "Payslip for Omar Coach" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Payslip: Omar Coach" })).toBeVisible();
  await expect(page.getByText(/This is a draft/)).toBeVisible();
  const slip = page.getByRole("region", { name: "Payslip" });
  await expect(slip).toContainText("Transport");
  await expect(slip).toContainText("Net pay");
  await axe();

  await page.goto("/payroll");
  await expect(page.getByRole("table", { name: "Payroll runs" })).toContainText("Waiting for approval");
});

test("staff pay screens fit a phone", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["/payroll", runUrl, staffUrl]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});
