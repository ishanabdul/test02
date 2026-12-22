import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  changeTemporaryPassword,
  expectNoHorizontalOverflow,
  OWNER_PASSWORD,
  ownerSeed,
  signIn,
  watchConsole,
} from "./helpers";

/**
 * Phase 3 flows through the real UI, API and database. Tests run in order and share state.
 * Requirement ids: BRN-001..004, BRN-009, SEC-002, SEC-003, SEC-007, SEC-008, UX-003 (docs/REQUIREMENTS-TRACEABILITY.md).
 */
test.describe.configure({ mode: "serial" });

const RECEPTION_PASSWORD = "harbour-violet-meadow-2026";
const BRANCH = { code: "E2EAQ", name: "Al Qusais Test Branch" };
const shared: {
  branchUrl?: string;
  otherBranchUrl?: string;
  receptionEmail: string;
  receptionTemp?: string;
} = {
  receptionEmail: "reception.e2e@example.test",
};

let ownerPage: Page;
let ownerProblems: string[];

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  // A page in an explicit context (axe-core/playwright needs one).
  ownerPage = await (await browser.newContext()).newPage();
  ownerProblems = watchConsole(ownerPage);
});
test.afterAll(async () => {
  await ownerPage.context().close();
});
test.afterEach(() => {
  expect(ownerProblems, "console errors on the owner's pages").toEqual([]);
});

test("a wrong password is refused without saying which part was wrong", async ({ page }) => {
  const problems = watchConsole(page, [401]);
  await signIn(page, ownerSeed().email, "not-the-password");
  await expect(page.locator(".alert--danger")).toContainText(/email or password/i);
  await expect(page).toHaveURL(/\/login/);
  expect(problems).toEqual([]);
});

test("first sign-in forces a password change, then shows the branches", async () => {
  const seed = ownerSeed();
  await ownerPage.goto("/");
  await expect(ownerPage).toHaveURL(/\/login/);
  await signIn(ownerPage, seed.email, seed.temporaryPassword);
  await changeTemporaryPassword(ownerPage, seed.temporaryPassword, OWNER_PASSWORD);
  // The overview lists the branches from the API; no manager is assigned yet, so it says so.
  await expect(ownerPage.getByText(/3 branches have no manager/)).toBeVisible();
  await expectNoHorizontalOverflow(ownerPage);
  await ownerPage.goto("/branches");
  await expect(ownerPage.getByRole("heading", { name: "Branches", level: 1 })).toBeVisible();
  // Branches come from the API (sample seed data), never from the UI code.
  await expect(ownerPage.locator("tbody tr")).toHaveCount(3);
  shared.otherBranchUrl =
    (await ownerPage.getByRole("link", { name: "Umm Al Quwain" }).getAttribute("href")) ?? undefined;
  await expectNoHorizontalOverflow(ownerPage);
});

test("owner opens a new branch without any code change", async () => {
  await ownerPage.getByRole("button", { name: "Add branch" }).click();
  const drawer = ownerPage.getByRole("dialog", { name: "Add branch" });
  await drawer.getByRole("button", { name: "Create branch" }).click();
  await expect(drawer.getByText("Enter the branch name.")).toBeVisible();
  await drawer.getByLabel("Branch code", { exact: true }).fill(BRANCH.code);
  await drawer.getByLabel("Name", { exact: true }).fill(BRANCH.name);
  await drawer.getByLabel("City (optional)", { exact: true }).fill("Dubai");
  await drawer.getByRole("button", { name: "Create branch" }).click();
  await expect(ownerPage.getByRole("heading", { name: BRANCH.name, level: 1 })).toBeVisible();
  shared.branchUrl = new URL(ownerPage.url()).pathname;
  await expect(ownerPage.getByText("Asia/Dubai, AED")).toBeVisible();

  // Edit sends If-Match with the row version.
  await ownerPage.getByRole("button", { name: "Edit details" }).click();
  const edit = ownerPage.getByRole("dialog", { name: "Edit branch" });
  await edit.getByLabel("Phone (optional)", { exact: true }).fill("+971 4 000 0000");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await expect(ownerPage.getByText("+971 4 000 0000")).toBeVisible();

  // The top-bar scope reflects the new branch count.
  await expect(ownerPage.getByText("4 active")).toBeVisible();
});

test("an employee is added at the branch and made its manager", async () => {
  await ownerPage.goto("/staff");
  await ownerPage.getByRole("button", { name: "Add employee" }).click();
  const drawer = ownerPage.getByRole("dialog", { name: "Add employee" });
  await drawer.getByLabel("Employee number", { exact: true }).fill("E2E-001");
  await drawer.getByLabel("Full name", { exact: true }).fill("Rania Haddad");
  await drawer.getByLabel("Branch", { exact: true }).selectOption({ label: BRANCH.name });
  await drawer.getByLabel("Position", { exact: true }).fill("Receptionist");
  await drawer.getByRole("button", { name: "Add employee" }).click();
  await expect(drawer).toBeHidden();
  const row = ownerPage.getByRole("row", { name: /Rania Haddad/ });
  await expect(row).toContainText(BRANCH.name);

  await ownerPage.goto(shared.branchUrl!);
  await ownerPage.getByRole("tab", { name: "Staff" }).click();
  const staffRow = ownerPage.getByRole("row", { name: /Rania Haddad/ });
  await staffRow.getByRole("button", { name: "Make manager" }).click();
  await expect(staffRow.getByText("Branch manager")).toBeVisible();
});

test("a user is created, shown a one-time password, and given a role at one branch", async () => {
  await ownerPage.goto("/users");
  await ownerPage.getByRole("button", { name: "Add user" }).click();
  const drawer = ownerPage.getByRole("dialog", { name: "Add user" });
  await drawer.getByLabel("Email", { exact: true }).fill(shared.receptionEmail);
  await drawer.getByLabel("Full name", { exact: true }).fill("Rania Haddad");
  await drawer
    .getByLabel("Linked employee (optional)", { exact: true })
    .selectOption({ label: "Rania Haddad (E2E-001)" });
  await drawer.getByRole("button", { name: "Create user" }).click();
  const created = ownerPage.getByRole("dialog", { name: "User created" });
  shared.receptionTemp = (await created.getByTestId("temp-password").textContent()) ?? undefined;
  expect(shared.receptionTemp).toMatch(/^\S{16,}$/);
  await created.getByRole("link", { name: "Add roles" }).click();

  await expect(ownerPage.getByRole("heading", { name: /Rania Haddad/, level: 1 })).toBeVisible();
  await ownerPage.getByRole("button", { name: "Assign role" }).click();
  const assign = ownerPage.getByRole("dialog", { name: /Assign a role/ });
  await assign.getByLabel("Role", { exact: true }).selectOption({ label: "Receptionist" });
  await assign.getByLabel("Branch", { exact: true }).selectOption({ label: BRANCH.name });
  await assign.getByRole("button", { name: "Assign role" }).click();
  await expect(assign).toBeHidden();
  await expect(ownerPage.getByRole("row", { name: /Receptionist/ })).toContainText(BRANCH.name);
});

test("a branch-scoped user sees only their branch and is denied the others", async ({ browser }) => {
  const page = await browser.newPage();
  const problems = watchConsole(page, [403, 404]);
  await signIn(page, shared.receptionEmail, shared.receptionTemp!);
  await changeTemporaryPassword(page, shared.receptionTemp!, RECEPTION_PASSWORD);
  await page.goto("/branches");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByRole("link", { name: BRANCH.name })).toBeVisible();
  await expect(page.getByText(BRANCH.name, { exact: true }).first()).toBeVisible();

  // Administration is absent from the navigation, and the API refuses it anyway.
  await expect(page.getByRole("link", { name: "Users" })).toHaveCount(0);
  await page.goto("/users");
  await expect(page.getByText(/needs organisation-wide user administration/)).toBeVisible();

  // Another branch's page, opened by URL, is refused by the API.
  await page.goto(shared.otherBranchUrl!);
  await expect(page.getByText(/does not exist, or you do not have access/)).toBeVisible();
  expect(problems).toEqual([]);
  await page.close();
});

test("deactivating a branch needs a reason and its name, and keeps its history", async () => {
  await ownerPage.goto(shared.branchUrl!);
  await ownerPage.getByRole("button", { name: "Deactivate" }).click();
  const dialog = ownerPage.getByRole("dialog", { name: `Deactivate ${BRANCH.name}?` });
  await dialog.getByLabel("Reason", { exact: true }).fill("Lease ended (e2e)");
  await dialog.getByLabel(`Type ${BRANCH.name} to confirm`, { exact: true }).fill("wrong name");
  await dialog.getByRole("button", { name: "Deactivate branch" }).click();
  await expect(dialog.locator(".alert--danger")).toContainText("Type the branch name exactly");
  await dialog.getByLabel(`Type ${BRANCH.name} to confirm`, { exact: true }).fill(BRANCH.name);
  await dialog.getByRole("button", { name: "Deactivate branch" }).click();
  await expect(dialog).toBeHidden();
  await expect(ownerPage.getByText(/Reason: Lease ended \(e2e\)/)).toBeVisible();

  // Staff history is still there; new assignments are blocked.
  await ownerPage.getByRole("tab", { name: "Staff" }).click();
  await expect(ownerPage.getByRole("row", { name: /Rania Haddad/ })).toBeVisible();
  await expect(ownerPage.getByRole("button", { name: "Assign employee" })).toBeDisabled();

  await ownerPage.goto("/branches");
  await ownerPage.getByRole("button", { name: "Inactive" }).click();
  await expect(ownerPage.getByRole("link", { name: BRANCH.name })).toBeVisible();
});

test("the audit log shows who did what, with the reason", async () => {
  await ownerPage.goto("/audit");
  await ownerPage.getByLabel("Branch", { exact: true }).selectOption({ label: `${BRANCH.name} (inactive)` });
  const row = ownerPage.getByRole("row", { name: /Branch deactivated/ });
  await expect(row).toContainText("Organisation Owner");
  await expect(row).toContainText("Reason: Lease ended (e2e)");
  await row.getByRole("button", { name: "Details" }).click();
  await expect(ownerPage.locator("table.diff")).toContainText("isActive");

  // Reactivate so later screenshots show a normal state.
  await ownerPage.goto(shared.branchUrl!);
  await ownerPage.getByRole("button", { name: "Activate" }).click();
  await ownerPage.getByRole("dialog").getByRole("button", { name: "Activate branch" }).click();
  await expect(ownerPage.getByText("Active", { exact: true }).first()).toBeVisible();
});

const VIEWPORTS = [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "desktop", width: 1440, height: 900 },
];

for (const vp of VIEWPORTS) {
  test(`screens fit the ${vp.name} viewport without horizontal scrolling`, async () => {
    await ownerPage.setViewportSize({ width: vp.width, height: vp.height });
    for (const path of [
      "/",
      "/login",
      "/branches",
      shared.branchUrl!,
      "/staff",
      "/users",
      "/roles",
      "/audit",
    ]) {
      await ownerPage.goto(path);
      await ownerPage.waitForLoadState("networkidle");
      await expect(ownerPage.locator(".skeleton-row")).toHaveCount(0);
      await expectNoHorizontalOverflow(ownerPage);
      const name = path === shared.branchUrl ? "branch-detail" : path === "/" ? "overview" : path.slice(1);
      await ownerPage.screenshot({ path: test.info().outputPath(`${vp.name}-${name}.png`), fullPage: true });
    }
  });
}

// UX-004: automated WCAG 2.2 A/AA scan of every Phase 3 screen, signed in as the owner.
test("screens have no automatically detectable WCAG 2.2 AA violations", async () => {
  await ownerPage.setViewportSize({ width: 1440, height: 900 });
  const report: string[] = [];
  for (const path of ["/", "/branches", shared.branchUrl!, "/staff", "/users", "/roles", "/audit"]) {
    await ownerPage.goto(path);
    await ownerPage.waitForLoadState("networkidle");
    await expect(ownerPage.locator(".skeleton-row")).toHaveCount(0);
    const result = await new AxeBuilder({ page: ownerPage })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    for (const v of result.violations)
      report.push(
        `${path}: ${v.id} (${v.impact}) ${v.help} -> ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
      );
  }
  // Signed-out screens.
  const context = await ownerPage.context().browser()!.newContext();
  const anon = await context.newPage();
  for (const path of ["/login"]) {
    await anon.goto(path);
    await anon.waitForLoadState("networkidle");
    const result = await new AxeBuilder({ page: anon })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    for (const v of result.violations)
      report.push(
        `${path}: ${v.id} (${v.impact}) ${v.help} -> ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
      );
  }
  await context.close();
  expect(report, report.join("\n")).toEqual([]);
});

test("the app can be added to a phone's home screen", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const m = (await res.json()) as {
    name: string;
    display: string;
    start_url: string;
    icons: { src: string; sizes: string; purpose?: string }[];
  };
  expect(m.name).toBe("Red Belt Academy ERP");
  expect(m.display).toBe("standalone");
  expect(m.start_url).toBe("/");
  expect(m.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  expect(m.icons.some((i) => i.purpose === "maskable")).toBe(true);
  for (const src of [...m.icons.map((i) => i.src), "/apple-icon.png", "/icon.svg"]) {
    const icon = await request.get(src);
    expect(icon.ok(), src).toBe(true);
  }
});
