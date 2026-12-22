import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 4 catalogue, programmes and ranks through the real UI, API and database. Runs after
 * phase3.spec.ts (which sets the owner's password). Requirement ids: ACT-001..003, OD-032.
 */
test.describe.configure({ mode: "serial" });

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

test("the initial activities are seeded and levels can be added in order", async () => {
  await page.goto("/activities");
  await expect(page.getByRole("heading", { level: 1, name: "Activities and levels" })).toBeVisible();
  for (const name of ["Karate", "Taekwondo", "Kalari", "Roller skating"])
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
  const karate = page.getByRole("region", { name: "Karate", exact: true });
  for (const belt of ["White belt", "Yellow belt", "Orange belt"]) {
    await karate.getByRole("button", { name: "Add level to Karate" }).click();
    await page.getByLabel("Name", { exact: true }).fill(belt);
    await page.getByRole("dialog").getByRole("button", { name: "Add level" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(karate.getByRole("button", { name: `Edit ${belt}` })).toBeVisible();
  }
  await expect(karate.getByRole("list", { name: /Karate levels/ }).getByRole("listitem")).toHaveText([
    /White belt/,
    /Yellow belt/,
    /Orange belt/,
  ]);
});

test("an age group and a programme are added for a branch", async () => {
  await page.goto("/activities");
  await page.getByRole("button", { name: "Add age group" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Little Tigers");
  await page.getByLabel(/^Youngest age/).fill("4");
  await page.getByLabel(/^Oldest age/).fill("7");
  await page.getByRole("dialog").getByRole("button", { name: "Add age group" }).click();
  await expect(page.getByRole("region", { name: "Age groups" }).getByText("4 to 7")).toBeVisible();

  await page.goto("/programmes");
  await expect(page.getByRole("heading", { level: 1, name: "Programmes" })).toBeVisible();
  await expect(page.getByText("No programmes yet")).toBeVisible();
  await page.getByRole("button", { name: "Add programme" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Branch", { exact: true }).selectOption({ index: 1 });
  await dialog.getByLabel("Activity", { exact: true }).selectOption({ label: "Karate" });
  await dialog.getByLabel(/^Level/).selectOption({ label: "White belt" });
  await dialog.getByLabel(/^Age group/).selectOption({ label: "Little Tigers" });
  await dialog.getByLabel("Name", { exact: true }).fill("Kids Karate");
  await dialog.getByRole("button", { name: "Add programme" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const row = page.getByRole("row", { name: /Kids Karate/ });
  await expect(row).toContainText("White belt");
  await expect(row).toContainText("Little Tigers");
  await expect(row).toContainText("Active");

  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test("a rank is recorded on a student, becomes current, and a voided award stays in history", async () => {
  await page.goto("/students/new");
  await page.getByRole("combobox", { name: "Branch", exact: true }).selectOption({ index: 1 });
  await page.getByLabel("First name", { exact: true }).fill("Omar");
  await page.getByLabel("Family name", { exact: true }).fill("Belt");
  await page.getByLabel(/Add a parent or guardian now/).uncheck();
  await page.getByRole("button", { name: "Register student" }).click();
  await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}$/);

  const ranks = page.getByRole("region", { name: "Ranks" });
  await expect(ranks.getByText("No ranks recorded yet.")).toBeVisible();
  for (const belt of ["White belt", "Yellow belt"]) {
    await ranks.getByRole("button", { name: "Record rank" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Activity", { exact: true }).selectOption({ label: "Karate" });
    await dialog.getByLabel("Level awarded").selectOption({ label: belt });
    await dialog.getByRole("button", { name: "Record rank" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  const current = ranks.getByRole("list", { name: "Current ranks" });
  await expect(current.getByRole("listitem")).toHaveCount(1);
  await expect(current).toContainText("Yellow belt");

  await ranks.getByRole("button", { name: /Show rank history \(2\)/ }).click();
  await ranks.getByRole("button", { name: "Void Yellow belt" }).click();
  await page.getByLabel("Reason").fill("Recorded by mistake");
  await page.getByRole("button", { name: "Void award" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(current).toContainText("White belt");
  const history = ranks.getByRole("list", { name: /Rank history/ });
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history).toContainText("Voided: Recorded by mistake");
});

test("catalogue and programme pages fit a phone screen", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["/activities", "/programmes"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});
