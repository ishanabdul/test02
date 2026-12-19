import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/** Phase 9 student import through the real UI: upload, check, approve, open, undo. */
test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let branch = "";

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

test("a spreadsheet is checked row by row, imported on approval, and undone", async () => {
  await page.goto("/programmes");
  branch = (await page
    .getByRole("row", { name: /Kids Karate/ })
    .getByRole("cell")
    .nth(1)
    .textContent())!.trim();

  await page.goto("/imports");
  await expect(page.getByRole("heading", { level: 1, name: "Import data" })).toBeVisible();
  const [template] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download template" }).click(),
  ]);
  expect(template.suggestedFilename()).toBe("students-import-template.csv");

  const csv = [
    "first_name,last_name,date_of_birth,branch,guardian_name,guardian_phone,guardian_whatsapp",
    `Layla,Importson,12/05/2017,${branch},Huda Importson,050 765 4321,yes`,
    `Sami,Importson,2016-09-30,${branch},Huda Importson,050 765 4321,yes`,
    `Bad,Row,30/30/2016,Nowhere,,,`,
  ].join("\n");
  await page.getByRole("button", { name: "Upload file" }).click();
  const d = page.getByRole("dialog", { name: "Upload a file" });
  await d
    .getByLabel("CSV file", { exact: true })
    .setInputFiles({ name: "new-students.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await axe();
  await d.getByRole("button", { name: "Check file" }).click();
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "new-students.csv" })).toBeVisible();
  const rows = page.getByRole("table", { name: "Import rows" });
  await expect(rows.getByRole("row", { name: /Layla Importson/ })).toContainText("Ready");
  await expect(rows.getByRole("row", { name: /Layla Importson/ })).toContainText("Read as day/month");
  await expect(rows.getByRole("row", { name: /^4 / })).toContainText("Problem");
  await expect(rows.getByRole("row", { name: /^4 / })).toContainText('No branch is called "Nowhere"');
  await axe();

  await page.getByRole("button", { name: "Import 2 students" }).click();
  await expect(page.getByText("Imported", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Summary" })).toContainText(`${branch} 2`);
  await expect(rows.getByRole("row", { name: /Sami Importson/ })).toContainText(
    "Linked to an existing guardian",
  );
  await rows.getByRole("link", { name: "Layla Importson" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Layla Importson/ })).toBeVisible();
  await page.goBack();

  await page.getByRole("button", { name: "Undo import" }).click();
  const u = page.getByRole("dialog", { name: "Undo import" });
  await u.getByLabel("Reason", { exact: true }).fill("Practice run");
  await u.getByRole("button", { name: "Undo import" }).click();
  await expect(u).toBeHidden();
  await expect(page.getByText("This import was undone")).toBeVisible();
});

test("the import pages fit a phone screen", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/imports");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.setViewportSize({ width: 1280, height: 800 });
});
