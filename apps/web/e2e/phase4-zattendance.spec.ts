import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Phase 4 enrolment, class places and the attendance register through the real UI. Runs after
 * phase4-timetable.spec.ts (which creates the "Kids Karate Monday" class). CLS-004, ATT-001..003.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let branch = "";
let studentUrl = "";
let classUrl = "";
let registerUrl = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  page = await (await browser.newContext()).newPage();
  problems = watchConsole(page, [409, 422]);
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

test("a student is enrolled in a programme and given a place in a class", async () => {
  await page.goto("/programmes");
  branch = (await page
    .getByRole("row", { name: /Kids Karate/ })
    .getByRole("cell")
    .nth(1)
    .textContent())!.trim();

  await page.goto("/students/new");
  await page.getByRole("combobox", { name: "Branch", exact: true }).selectOption({ label: branch });
  await page.getByLabel("First name", { exact: true }).fill("Yusuf");
  await page.getByLabel("Family name", { exact: true }).fill("Karimi");
  await page.getByLabel(/^Date of birth/).fill("2017-05-21");
  await page.getByLabel("Full name", { exact: true }).fill("Sara Karimi");
  await page.getByLabel("Relationship", { exact: true }).fill("Mother");
  await page.getByLabel("Mobile", { exact: true }).fill("+971 50 300 1122");
  await page.getByLabel(/has given consent/).check();
  await page.getByRole("button", { name: "Register student" }).click();
  await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}$/);
  studentUrl = page.url();

  const section = page.getByRole("region", { name: "Programmes and classes" });
  await expect(section.getByText("Not enrolled in any programme.")).toBeVisible();
  await section.getByRole("button", { name: "Enrol" }).click();
  const enrol = page.getByRole("dialog", { name: "Enrol in a programme" });
  await enrol.getByLabel("Programme", { exact: true }).selectOption({ label: "Kids Karate" });
  await enrol.getByRole("button", { name: "Enrol" }).click();
  await expect(enrol).toBeHidden();
  await expect(section.locator("strong", { hasText: "Kids Karate" })).toBeVisible();
  await expect(section.getByText("Not in a class yet.")).toBeVisible();

  await section.getByRole("button", { name: "Add to class for Kids Karate" }).click();
  const place = page.getByRole("dialog", { name: "Add to a class" });
  await place.getByLabel("Class", { exact: true }).selectOption({ label: "Kids Karate Monday" });
  await place.getByRole("button", { name: "Add to class" }).click();
  await expect(place).toBeHidden();
  await section.getByRole("link", { name: "Kids Karate Monday" }).click();
  await expect(page).toHaveURL(/\/classes\/[0-9a-f-]{36}$/);
  classUrl = page.url();
  const roster = page.getByRole("region", { name: "Students" });
  await expect(roster.getByRole("link", { name: "Yusuf Karimi" })).toBeVisible();
  await expect(roster.getByText(/1 of 12 places taken/)).toBeVisible();
  await axe();
});

/** A 30-minute slot starting a few minutes from now in the branch's time zone (sample branches use Asia/Dubai). */
function laterToday() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const at = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const start = at("hour") * 60 + at("minute") + 5;
  const hhmm = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return start + 30 < 24 * 60 ? { start: hhmm(start), end: hhmm(start + 30) } : null;
}

test("attendance is marked and saved on today's register", async () => {
  const slot = laterToday();
  test.skip(slot === null, "Too close to midnight in the branch's time zone to add a session today");
  await page.goto(classUrl);
  await page.getByRole("button", { name: "One-off session" }).click();
  const d = page.getByRole("dialog", { name: "Add a one-off session" });
  await d.getByLabel("Starts", { exact: true }).fill(slot!.start);
  await d.getByLabel("Ends", { exact: true }).fill(slot!.end);
  await d.getByRole("button", { name: "Add session" }).click();
  await expect(d).toBeHidden();

  const today = page
    .getByRole("list", { name: "Upcoming sessions" })
    .getByRole("listitem")
    .filter({ hasText: `${slot!.start}–${slot!.end}` });
  await today.getByRole("link", { name: /^Register/ }).click();
  await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
  registerUrl = page.url();
  await expect(page.getByRole("heading", { level: 1, name: /Register: Kids Karate Monday/ })).toBeVisible();

  const row = page.getByRole("group", { name: "Attendance for Yusuf Karimi" });
  await expect(page.getByText("Nothing marked yet")).toBeVisible();
  await page.getByRole("button", { name: "Mark the rest present" }).click();
  await expect(row.getByRole("button", { name: "Present" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("1 unsaved change")).toBeVisible();
  await row.getByRole("button", { name: "Late" }).click();
  await page.getByRole("button", { name: "Save attendance" }).click();
  await expect(page.getByText("All saved")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 }).getByText("Held")).toBeVisible();
  await expect(page.getByText("1 late")).toBeVisible();

  // A change on the same day is allowed and kept in the history.
  await page.reload();
  await expect(row.getByRole("button", { name: "Late" })).toHaveAttribute("aria-pressed", "true");
  await row.getByRole("button", { name: "Present" }).click();
  await page.getByRole("button", { name: "Save attendance" }).click();
  await expect(page.getByText("All saved")).toBeVisible();
  await expect(page.getByText("1 change", { exact: true })).toBeVisible();
  await axe();
});

test("the make-up search leaves out students already on the register", async () => {
  test.skip(!registerUrl, "No register was opened today");
  await page.goto(registerUrl);
  await page.getByRole("button", { name: "Add make-up student" }).click();
  const d = page.getByRole("dialog", { name: "Add a make-up student" });
  await d.getByLabel("Find a student", { exact: true }).fill("Yusuf");
  // The only match is already on the register, so nobody is offered.
  await expect(d.getByText("No matching students at this branch.")).toBeVisible();
  await d.getByRole("button", { name: "Cancel" }).click();
  await expect(d).toBeHidden();
});

test("register and roster screens fit a phone", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of [registerUrl, classUrl, studentUrl].filter(Boolean)) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  if (registerUrl) {
    // On a phone the name sits on its own line and the four marks span the row at a 44px touch height.
    await page.goto(registerUrl);
    const name = page.getByText("Yusuf Karimi", { exact: true });
    const marks = page.getByRole("group", { name: "Attendance for Yusuf Karimi" });
    const n = (await name.boundingBox())!;
    const m = (await marks.boundingBox())!;
    expect(m.y, "marks below the name").toBeGreaterThanOrEqual(n.y + n.height);
    expect(m.width, "marks use the row's width").toBeGreaterThan(300);
    for (const b of await marks.getByRole("button").all())
      expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});
