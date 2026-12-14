import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 4 classes, weekly times and the timetable through the real UI. Runs after
 * phase4-programmes.spec.ts (which creates the "Kids Karate" programme). CLS-001..003, CLS-006.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let branch = "";
let classUrl = "";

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

test("a coach is hired and a facility is added at the programme's branch", async () => {
  await page.goto("/programmes");
  branch = (await page
    .getByRole("row", { name: /Kids Karate/ })
    .getByRole("cell")
    .nth(1)
    .textContent())!.trim();
  expect(branch).not.toBe("");

  await page.goto("/staff");
  await page.getByRole("button", { name: "Add employee" }).click();
  const drawer = page.getByRole("dialog", { name: "Add employee" });
  await drawer.getByLabel("Employee number", { exact: true }).fill("E2E-COACH");
  await drawer.getByLabel("Full name", { exact: true }).fill("Omar Coach");
  await drawer.getByLabel("Branch", { exact: true }).selectOption({ label: branch });
  await drawer.getByLabel("Position", { exact: true }).fill("Coach");
  await drawer.getByRole("button", { name: "Add employee" }).click();
  await expect(drawer).toBeHidden();

  await page.goto("/branches");
  await page.getByRole("link", { name: branch, exact: true }).click();
  await page.getByRole("tab", { name: "Facilities" }).click();
  await page.getByRole("button", { name: "Add facility" }).click();
  const f = page.getByRole("dialog", { name: "Add facility" });
  await f.getByLabel("Name", { exact: true }).fill("Main hall");
  await f.getByLabel(/^Type/).fill("Hall");
  await f.getByRole("button", { name: "Add facility" }).click();
  await expect(f).toBeHidden();
  await expect(
    page.getByRole("region", { name: "Facilities" }).getByRole("button", { name: "Edit Main hall" }),
  ).toBeVisible();
});

async function addClass(name: string, withCoach: boolean) {
  await page.goto("/classes");
  await page.getByRole("button", { name: "Add class" }).click();
  const d = page.getByRole("dialog", { name: "Add class" });
  await d.getByLabel("Branch", { exact: true }).selectOption({ label: branch });
  await d.getByLabel("Programme", { exact: true }).selectOption({ label: "Kids Karate" });
  await d.getByLabel("Class name", { exact: true }).fill(name);
  await d.getByLabel(/^Facility/).selectOption({ label: "Main hall" });
  await d.getByLabel("Places", { exact: true }).fill("12");
  if (withCoach) await d.getByRole("checkbox", { name: /Omar Coach/ }).check();
  await d.getByRole("button", { name: "Create class" }).click();
  await expect(page).toHaveURL(/\/classes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
}

async function addMondaySlot(start: string, end: string) {
  await page.getByRole("region", { name: "Weekly times" }).getByRole("button", { name: "Add" }).click();
  const d = page.getByRole("dialog", { name: "Add a weekly time" });
  await d.getByLabel("Day", { exact: true }).selectOption({ label: "Monday" });
  await d.getByLabel("Starts", { exact: true }).fill(start);
  await d.getByLabel("Ends", { exact: true }).fill(end);
  await d.getByRole("button", { name: "Add and create sessions" }).click();
  return d;
}

test("a class gets a weekly time and its sessions appear with the coach", async () => {
  await addClass("Kids Karate Monday", true);
  classUrl = page.url();
  await expect(page.getByRole("region", { name: "Coaches" }).getByText("Omar Coach")).toBeVisible();
  const d = await addMondaySlot("17:00", "18:00");
  await expect(d).toBeHidden();
  await expect(
    page.getByRole("region", { name: "Weekly times" }).getByText("Monday 17:00–18:00"),
  ).toBeVisible();
  const sessions = page.getByRole("list", { name: "Upcoming sessions" });
  await expect(sessions.getByRole("listitem").first()).toContainText("17:00–18:00");
  await expect(sessions.getByRole("listitem").first()).toContainText("Omar Coach");
  await axe();
});

test("a second class in the same hall at an overlapping time is refused, with the dates", async () => {
  await addClass("Kids Karate Overlap", false);
  const d = await addMondaySlot("17:30", "18:30");
  await expect(d.getByText("These sessions clash with other bookings")).toBeVisible();
  await expect(d.getByText(/The facility is booked/).first()).toBeVisible();
  await d.getByRole("button", { name: "Cancel" }).click();
  await expect(
    page.getByRole("region", { name: "Weekly times" }).getByText("No weekly times."),
  ).toBeVisible();
});

test("a session is cancelled with a reason and shown as cancelled on the timetable", async () => {
  await page.goto(classUrl);
  const first = page.getByRole("list", { name: "Upcoming sessions" }).getByRole("listitem").first();
  await first.getByRole("button", { name: /^Cancel/ }).click();
  await page.getByLabel("Reason").fill("Public holiday");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel session" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(first).toContainText("Cancelled");
  await expect(first).toContainText("Public holiday");

  await page.goto("/timetable");
  await expect(page.getByRole("heading", { level: 1, name: "Timetable" })).toBeVisible();
  // The cancelled session is the first upcoming Monday: this week or next. Wait for the week to load.
  await expect(
    page.getByRole("heading", { level: 2 }).or(page.getByText("No sessions this week")).first(),
  ).toBeVisible();
  if ((await page.getByText("Public holiday").count()) === 0)
    await page.getByRole("button", { name: /^Next/ }).click();
  await expect(page.getByText("Public holiday")).toBeVisible();
  await expect(page.getByRole("link", { name: "Kids Karate Monday" }).first()).toBeVisible();
  await axe();
});

test("class screens fit a phone", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["/classes", classUrl, "/timetable"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});
