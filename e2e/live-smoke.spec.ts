import { expect, test } from "@playwright/test";
import { AUTHENTICATED_APP_ROUTE_ROOTS } from "./helpers/app-routes";
import { loginAsDemo } from "./helpers/demo-session";

test.describe("Live unified-app smoke @chromium", () => {
  test("public shells render", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#root")).toBeVisible();
    await page.goto("/login");
    await expect(page.getByTestId("page-login")).toBeVisible();
    await page.goto("/signup");
    await expect(page.getByTestId("page-signup")).toBeVisible();
  });

  test("demo login reaches dashboard and route matrix", async ({ page }) => {
    await loginAsDemo(page);
    await expect(page.getByTestId("page-dashboard")).toBeVisible();

    for (const route of AUTHENTICATED_APP_ROUTE_ROOTS) {
      await page.goto(route.path);
      await expect(page.getByTestId("top-bar")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId(route.testId)).toBeVisible({ timeout: 60_000 });
    }
  });

  test("signup + login round-trip", async ({ page }) => {
    const email = `smoke-${Date.now()}@example.com`;
    const password = "SmokePass123!";
    await page.goto("/signup");
    await page.getByPlaceholder(/name|yugandhar/i).first().fill("Smoke Tester");
    await page.getByPlaceholder(/you@example.com|email/i).first().fill(email);
    const passwords = page.locator('input[type="password"]');
    await passwords.nth(0).fill(password);
    if ((await passwords.count()) > 1) await passwords.nth(1).fill(password);
    await page.getByRole("button", { name: /create account|sign up/i }).first().click();
    await expect(page).toHaveURL(/\/app\/dashboard/, { timeout: 60_000 });
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByPlaceholder(/you@example.com/i).first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.getByRole("button", { name: /sign in|log in/i }).first().click();
    await expect(page).toHaveURL(/\/app\/dashboard/, { timeout: 60_000 });
    await expect(page.getByTestId("page-dashboard")).toBeVisible();
  });
});
