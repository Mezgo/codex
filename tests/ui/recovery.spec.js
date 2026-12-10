const { test, expect } = require("@playwright/test");
const fixture = require("../../data/fixtures/daily-signals/2026-08-04.json");

test("un fallo inicial se recupera mostrando la fecha y los datos devueltos al reintentar", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/daily-signals?*", async (route) => {
    requests += 1;
    if (requests === 1) {
      return route.fulfill({ status: 500, json: { error: "Unable to load daily signals" } });
    }
    return route.fulfill({
      status: 200,
      json: { day: fixture.query.date, generatedAt: fixture.generatedAt, query: { date: fixture.query.date }, signals: fixture.signals }
    });
  });

  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("No pudimos cargar las señales");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.locator("#app-status")).toContainText(fixture.query.date);
  await expect(page.locator("#app-status")).toContainText(fixture.generatedAt);
  await expect(page.locator("[data-signal-id]:visible").first()).toBeVisible();
  expect(requests).toBe(2);
});
