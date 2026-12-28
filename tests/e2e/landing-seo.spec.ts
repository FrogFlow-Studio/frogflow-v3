import { expect, test } from "@playwright/test";
import { watch } from "./helpers.ts";

/**
 * Страницы аудита 28.12: правовые документы, список статей, кейсы, llms.txt и
 * заголовки безопасности страниц платформы. Ссылки из подвала ведут на живые
 * страницы, язык переключается, карта сайта их называет.
 */

test("правовые страницы: открываются из подвала, есть на четырёх языках", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Конфиденциальность", exact: true }).first().click();
  await expect(page).toHaveURL(/\/legal\/privacy$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Политика конфиденциальности");
  await page.getByRole("link", { name: "EN", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
  await page.goto("/legal/terms?lang=kk");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Пайдалану шарттары");
  expect(await page.goto("/legal/nope").then((r) => r?.status())).toBe(404);
  expect(errors).toEqual([]);
});

test("страницы платформы отдают заголовки защиты, витрина — без запрета фрейма", async ({
  request,
}) => {
  for (const path of ["/", "/legal/privacy", "/blog", "/cases/aateach"]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()["x-content-type-options"], path).toBe("nosniff");
    expect(res.headers()["x-frame-options"], path).toBe("SAMEORIGIN");
    expect(res.headers()["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
  }
});

test("список статей /blog ведёт на статью, статья называет дату правки", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/blog");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Статьи");
  // Строка списка — ссылка целиком, заголовок статьи внутри неё.
  await page
    .getByRole("main")
    .getByRole("link")
    .filter({ has: page.getByRole("heading", { level: 2 }) })
    .first()
    .click();
  await expect(page).toHaveURL(/\/blog\/[a-z-]+$/);
  const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
  expect(ld).toContain('"dateModified"');
  expect(ld).toContain('"author"');
  expect(errors).toEqual([]);
});

test("кейс клиента показывает цифру с главной и переключает язык", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/cases/bovi");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("BOVI");
  await expect(page.getByText("850+", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "EN", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "BOVI: an AI consultant answers buyers in Instagram Direct",
  );
  expect(errors).toEqual([]);
});

test("llms.txt и карта страниц называют новые страницы", async ({ request }) => {
  const llms = await request.get("/llms.txt");
  expect(llms.status()).toBe(200);
  const txt = await llms.text();
  expect(txt.startsWith("# FrogFlow")).toBe(true);
  expect(txt).toContain("/legal/privacy?lang=en");
  const map = await (await request.get("/sitemap-pages.xml")).text();
  for (const loc of ["/legal/terms", "/blog</loc>", "/cases/aateach"]) expect(map).toContain(loc);
});
