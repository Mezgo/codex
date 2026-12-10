const { test, expect } = require("@playwright/test");

test("la respuesta real de Supabase aparece en el frontend", async ({ page }) => {
  const responsePromise = page.waitForResponse((response) => (
    new URL(response.url()).pathname === "/api/daily-signals"
      && new URL(response.url()).searchParams.get("latest") === "true"
  ));
  await page.goto("/");
  const response = await responsePromise;
  expect(response.status(), "La API debe responder correctamente desde Supabase").toBe(200);
  const payload = await response.json();
  expect(Array.isArray(payload.signals)).toBe(true);
  expect(payload.count).toBe(payload.signals.length);
  await expect(page.locator("#signals-container")).toHaveAttribute("aria-busy", "false");
  if (payload.count === 0) {
    await expect(page.getByText("No encontramos señales.")).toBeVisible();
  } else {
    const title = payload.signals[0].title;
    await page.getByLabel("Buscar señales").fill(title);
    await expect(page.locator("[data-signal-id]:visible").filter({ hasText: title })).toHaveCount(1);
    await expect(page.locator("#app-status")).toContainText(payload.day);
  }
});
