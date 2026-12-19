import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

export function ownerSeed(): { email: string; temporaryPassword: string } {
  return JSON.parse(readFileSync(join(import.meta.dirname, ".state", "owner.json"), "utf8"));
}

/**
 * Records console errors and warnings. The signed-out session probe (401 on /auth/me) is expected;
 * `allow` lists further expected failed-resource statuses for a test (e.g. a 404 for a denied branch).
 */
export function watchConsole(page: Page, allow: number[] = []) {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() !== "error" && m.type() !== "warning") return;
    const url = m.location().url;
    const failed = /Failed to load resource: the server responded with a status of (\d+)/.exec(m.text());
    if (failed) {
      const status = Number(failed[1]);
      if (status === 401 && url.endsWith("/api/v1/auth/me")) return;
      if (allow.includes(status) && url.includes("/api/v1/")) return;
    }
    problems.push(`${m.type()}: ${m.text()} (${url})`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function changeTemporaryPassword(page: Page, temporary: string, next: string) {
  await expect(page).toHaveURL(/\/change-password/);
  await page.getByLabel("Temporary password", { exact: true }).fill(temporary);
  await page.getByLabel("New password", { exact: true }).fill(next);
  await page.getByLabel("Confirm new password", { exact: true }).fill(next);
  await page.getByRole("button", { name: "Save new password" }).click();
  // Lands on the overview.
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening),/ }),
  ).toBeVisible();
}

export async function expectNoHorizontalOverflow(page: Page) {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const culprits = [...document.querySelectorAll("body *")]
      .filter((el) => {
        const b = el.getBoundingClientRect();
        return b.width > 0 && b.right > vw + 0.5;
      })
      .slice(0, 5)
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}.${String(el.className).replaceAll(" ", ".")} right=${Math.round(el.getBoundingClientRect().right)}`,
      );
    return { overflow: document.documentElement.scrollWidth - vw, culprits };
  });
  expect(r.overflow, `${page.url()} scrolls horizontally: ${r.culprits.join("; ")}`).toBeLessThanOrEqual(0);
}

/** Owner password set by phase3.spec.ts (specs run in file order on one worker). */
export const OWNER_PASSWORD = "kestrel-lantern-quarry-2026";
