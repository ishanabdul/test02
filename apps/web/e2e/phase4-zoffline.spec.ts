import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, OWNER_PASSWORD, ownerSeed, signIn, watchConsole } from "./helpers";

/**
 * Offline attendance (ATT-007, ATT-008) through the real UI and service worker. Runs after
 * phase4-zattendance.spec.ts, which adds a Kids Karate session today with Yusuf Karimi marked present.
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

const axe = async () => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual(
    [],
  );
};

/** Today in the sample branches' time zone (Asia/Dubai), written the way the offline page shows dates. */
const todayLabel = () => {
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
};
const todaysKarate = () =>
  page.getByRole("button", { name: `Open register for Kids Karate Monday, ${todayLabel()}` });

test("registers are downloaded for use without a connection", async () => {
  await page.getByRole("link", { name: "Offline registers" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Offline registers" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Connection" })).toContainText("Online");
  await expect(page.getByRole("heading", { level: 2, name: "Your registers" })).toBeVisible();
  await expect(page.getByText(/^Downloaded /)).toBeVisible();
  // Wait until the service worker controls the page, so the next load works offline.
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null);
  await page.waitForFunction(async () => (await caches.match("/offline")) !== undefined);
  await axe();
});

test("a mark made offline is kept on the device and sent when the connection returns", async () => {
  test.skip((await todaysKarate().count()) === 0, "No Kids Karate session today (added near midnight?)");
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Offline registers" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Connection" })).toContainText("No connection");
  await expect(page.getByText("Working without a connection")).toBeVisible();

  await todaysKarate().last().click();
  const row = page.getByRole("group", { name: "Attendance for Yusuf Karimi" });
  await expect(row.getByRole("button", { name: "Present" })).toHaveAttribute("aria-pressed", "true");
  await row.getByRole("button", { name: "Absent" }).click();
  await expect(row.getByRole("button", { name: "Absent" })).toHaveAttribute("aria-pressed", "true");
  const register = page.getByRole("list", { name: "Register" });
  await expect(register).toContainText("Saved on this device");
  await axe();

  // Still kept after a reload without a connection.
  await page.reload();
  await todaysKarate().last().click();
  await expect(register).toContainText("Saved on this device");

  await page.context().setOffline(false);
  await expect(page.getByRole("status", { name: "Connection" })).toContainText("Online");
  // Sent marks are folded into the fresh download, so the note goes and the mark stays.
  await expect(register).not.toContainText("Saved on this device");
  await expect(row.getByRole("button", { name: "Absent" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Refresh registers" })).toBeEnabled();
});

test("a clean send leaves nothing for a manager to review", async () => {
  await page.goto("/");
  await page.getByRole("link", { name: "Attendance to review" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Attendance to review" })).toBeVisible();
  await expect(page.getByText(/Nothing waiting/i)).toBeVisible();
  await axe();
});

test("the offline screen fits a phone", async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/offline");
  await expect(page.getByRole("heading", { level: 2, name: "Your registers" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("signing out warns before deleting marks that were not sent", async () => {
  await page.goto("/");
  const put = (state: string | null) =>
    page.evaluate(
      (st) =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open("rb-offline");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction("queue", "readwrite");
            const q = tx.objectStore("queue");
            if (st) q.put({ clientUuid: "e2e-unsent", state: st, status: "present", recordedAtDevice: "" });
            else q.delete("e2e-unsent");
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          };
        }),
      state,
    );
  await put("saved");
  await page.getByRole("button", { name: "Sign out" }).first().click();
  const d = page.getByRole("dialog", { name: "Attendance not sent yet" });
  await expect(d).toContainText("1 attendance mark is saved on this device");
  await expect(d.getByRole("link", { name: "Open offline registers" })).toBeVisible();
  await axe();
  await d.getByRole("button", { name: "Close" }).click();
  await expect(d).toBeHidden();
  await expect(
    page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening),/ }),
  ).toBeVisible();
  await put(null);
});
