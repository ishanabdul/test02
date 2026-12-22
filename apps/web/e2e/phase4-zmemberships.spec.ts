import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 4 membership plans and the membership lifecycle through the real UI. Runs after
 * phase4-zattendance.spec.ts (which enrols Yusuf Karimi in Kids Karate). MEM-001, MEM-003.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let branch = "";
let studentUrl = "";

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

test("a membership plan is added for a branch", async () => {
  await page.goto("/programmes");
  branch = (await page
    .getByRole("row", { name: /Kids Karate/ })
    .getByRole("cell")
    .nth(1)
    .textContent())!.trim();

  await page.goto("/membership-plans");
  await expect(page.getByRole("heading", { level: 1, name: "Membership plans" })).toBeVisible();
  await page.getByRole("button", { name: "Add plan" }).click();
  const d = page.getByRole("dialog", { name: "Add membership plan" });
  await d.getByLabel("Where it is offered", { exact: true }).selectOption({ label: branch });
  await d.getByLabel("Name", { exact: true }).fill("Monthly");
  await d.getByLabel("Price", { exact: true }).fill("350.5");
  await d.getByLabel("Registration fee", { exact: true }).fill("100");
  await d.getByRole("button", { name: "Add plan" }).click();
  await expect(d).toBeHidden();
  const row = page.getByRole("row", { name: /Monthly/ });
  await expect(row).toContainText("AED 350.50");
  await expect(row).toContainText("AED 100.00");
  await expect(row).toContainText(branch);
  await axe();
});

test("a membership is sold, paused, resumed and renewed, and a renewal is cancelled", async () => {
  await page.goto("/students");
  await page.getByLabel("Search students").fill("Yusuf");
  await page.getByRole("link", { name: /Yusuf Karimi/ }).click();
  await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}$/);
  studentUrl = page.url();
  const section = page.getByRole("region", { name: "Memberships" });
  await expect(section.getByText("No memberships yet.")).toBeVisible();

  await section.getByRole("button", { name: "Sell membership" }).click();
  const sell = page.getByRole("dialog", { name: "Sell a membership" });
  await sell.getByLabel("Plan", { exact: true }).selectOption({ label: "Monthly: AED 350.50 for 1 month" });
  await expect(sell.getByText(/Price AED 350\.50 plus AED 100\.00 registration/)).toBeVisible();
  await sell.getByRole("button", { name: "Sell membership" }).click();
  await expect(sell).toBeHidden();
  const list = section.getByRole("list", { name: "Memberships" });
  const first = list.getByRole("listitem").first();
  await expect(first).toContainText("Current");
  await expect(first).toContainText("AED 350.50 + AED 100.00 registration");

  await first.getByRole("button", { name: "Pause Monthly" }).click();
  const pause = page.getByRole("dialog", { name: "Pause Monthly" });
  await pause.getByLabel("Reason", { exact: true }).fill("Family travel");
  await pause.getByRole("button", { name: "Pause membership" }).click();
  await expect(pause).toBeHidden();
  await expect(first).toContainText("Paused");

  await first.getByRole("button", { name: "Resume Monthly" }).click();
  const resume = page.getByRole("dialog", { name: "Resume Monthly" });
  await expect(resume.getByText(/Paused for 1 day/)).toBeVisible();
  await resume.getByRole("button", { name: "Resume membership" }).click();
  await expect(resume).toBeHidden();
  await expect(first).toContainText("Current");

  await first.getByRole("button", { name: "Renew Monthly" }).click();
  const renew = page.getByRole("dialog", { name: "Renew Monthly" });
  await renew.getByRole("button", { name: "Renew" }).click();
  await expect(renew).toBeHidden();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  const next = list.getByRole("listitem").first();
  await expect(next).toContainText("Starts later");
  await expect(next).not.toContainText("registration");

  await next.getByRole("button", { name: "Cancel Monthly" }).click();
  const cancel = page.getByRole("dialog", { name: "Cancel Monthly" });
  await cancel.getByLabel("Reason", { exact: true }).fill("Renewed by mistake");
  await cancel.getByRole("button", { name: "Cancel membership" }).click();
  await expect(cancel).toBeHidden();
  await expect(next).toContainText("Cancelled");
  await expect(next).toContainText("Renewed by mistake");
  await axe();
});

test("the overview shows key figures for the owner's branches", async () => {
  await page.goto("/");
  const figures = page.getByRole("region", { name: "Key figures" });
  await expect(figures.getByText("Active students")).toBeVisible();
  await expect(figures.getByText("Sessions today")).toBeVisible();
  await expect(figures.getByText("Attendance, last 7 days")).toBeVisible();
  await expect(figures.getByText("Current memberships")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Memberships ending in the next 14 days" }),
  ).toBeVisible();
  await axe();
});

test("membership screens fit a phone", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["/", "/membership-plans", studentUrl]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});
