import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 4 students and guardians through the real UI, API and database. Runs after phase3.spec.ts
 * (which sets the owner's password). Requirement ids: STU-001..004, STU-007, GRD-001..002, OD-015a.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let profileUrl = "";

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

async function fillStudent(first: string, last: string, dob: string) {
  await page.goto("/students/new");
  await page.getByRole("combobox", { name: "Branch", exact: true }).selectOption({ index: 1 });
  await page.getByLabel("First name", { exact: true }).fill(first);
  await page.getByLabel("Family name", { exact: true }).fill(last);
  await page.getByLabel(/^Date of birth/).fill(dob);
}

test("register a student with a guardian and consent", async () => {
  await page.goto("/students");
  await expect(page.getByRole("heading", { name: "Students", level: 1 })).toBeVisible();
  await fillStudent("Layla", "Haddad", "2016-03-09");
  await page.getByLabel("Full name", { exact: true }).fill("Rania Haddad");
  await page.getByLabel("Relationship", { exact: true }).fill("Mother");
  await page.getByLabel("Mobile", { exact: true }).fill("+971 50 214 7781");
  await page.getByLabel(/has given consent/).check();
  await page.getByRole("button", { name: "Register student" }).click();
  await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}$/);
  profileUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: /Layla Haddad/ })).toBeVisible();
  await expect(page.locator(".code").first()).toHaveText(/^RB-\d{6}$/);
  const guardians = page.getByRole("region", { name: "Guardians" });
  await expect(guardians.locator("strong", { hasText: "Rania Haddad" })).toBeVisible();
  await expect(guardians.getByText("Primary", { exact: true })).toBeVisible();
  await expect(page.getByText("Guardian consent not recorded")).toHaveCount(0);
});

test("a possible duplicate is shown before a second record is created", async () => {
  await fillStudent("layla", "HADDAD", "2016-03-09");
  await page.getByLabel(/Add a parent or guardian now/).uncheck();
  await page.getByRole("button", { name: "Register student" }).click();
  await expect(page.getByText("This student may already be registered")).toBeVisible();
  await expect(page.getByRole("link", { name: "Layla Haddad" })).toBeVisible();
  await expect(page).toHaveURL(/\/students\/new$/);
  await page.getByRole("button", { name: /different person: register anyway/ }).click();
  await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Guardian consent not recorded")).toBeVisible();
});

test("medical information is saved and shown in the restricted section", async () => {
  await page.goto(profileUrl);
  await page.getByRole("button", { name: "Add medical information" }).click();
  await page.getByLabel(/Allergies/).fill("Peanuts (severe)");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Peanuts (severe)")).toBeVisible();
});

test("withdraw keeps the record and hides it from the active list", async () => {
  await page.goto(profileUrl);
  await page.getByRole("button", { name: "Withdraw" }).click();
  await page.getByLabel("Reason", { exact: true }).fill("Family moved to Abu Dhabi");
  await page.getByRole("button", { name: "Withdraw student" }).click();
  await expect(page.getByRole("heading", { level: 1 }).getByText("Withdrawn")).toBeVisible();
  await page.goto("/students");
  await page.getByLabel("Search students").fill("Layla");
  await expect(page.getByRole("link", { name: "Layla Haddad" })).toHaveCount(1); // the second record
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(page.getByRole("link", { name: "Layla Haddad" })).toHaveCount(2);
});

test("student screens fit a phone and have no automatically detectable WCAG 2.2 AA violations", async () => {
  const report: string[] = [];
  for (const vp of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(vp);
    for (const path of ["/students", "/students/new", profileUrl]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.locator(".skeleton-row")).toHaveCount(0);
      await expectNoHorizontalOverflow(page);
      if (vp.width < 1000) continue;
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      for (const v of result.violations)
        report.push(`${path}: ${v.id} ${v.help} -> ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
    }
  }
  expect(report, report.join("\n")).toEqual([]);
});
