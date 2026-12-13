import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/** «Покупатели (v4)»: продавец видит покупателя своего магазина с числом заказов. */
test("«Покупатели (v4)»: покупатель магазина и его заказы", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-buyers");
  await expect(page.getByRole("heading", { name: "Покупатели (v4)", exact: true })).toBeVisible();
  const buyer = page.getByRole("listitem").filter({ hasText: /заказов: [1-9]/ });
  await expect(buyer.first()).toBeVisible();
  expect(errors).toEqual([]);
});

/** «Вернуть ушедших» (125) на «Покупателях (v4)»: серия включается и остаётся включённой. */
test("«Покупатели (v4)»: возвратные продажи сохраняются", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-buyers");
  await expect(page.getByRole("heading", { name: "Вернуть ушедших", exact: true })).toBeVisible();
  // На странице несколько карточек со «Включено»: берём форму возвратных продаж.
  const wb = page.locator("form").filter({ hasText: "Первое, дней после заказа" });
  const on = wb.getByLabel("Включено", { exact: true });
  await expect(on).not.toBeChecked();
  await on.check();
  await wb.getByLabel("Промокод", { exact: true }).fill("back10");
  await wb.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(wb.getByText("Сохранено", { exact: true })).toBeVisible();
  await page.reload();
  await expect(on).toBeChecked();
  await expect(wb.getByLabel("Промокод", { exact: true })).toHaveValue("BACK10");

  // «Похожие материалы» (145): дни и включение сохраняются.
  await expect(
    page.getByRole("heading", { name: "Похожие материалы после покупки", exact: true }),
  ).toBeVisible();
  const sm = page.locator("form").filter({ hasText: "Через сколько дней после выдачи" });
  await sm.getByLabel("Через сколько дней после выдачи", { exact: true }).fill("10");
  await sm.getByLabel("Включено", { exact: true }).check();
  await sm.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(sm.getByText("Сохранено", { exact: true })).toBeVisible();
  await page.reload();
  await expect(sm.getByLabel("Включено", { exact: true })).toBeChecked();
  await expect(sm.getByLabel("Через сколько дней после выдачи", { exact: true })).toHaveValue("10");
  expect(errors).toEqual([]);
});

/** «Разговоры (v4)»: чек на проверке — не разговор, страница честно говорит, что никто не ждёт. */
test("«Разговоры (v4)»: только те, кто ждёт ответа", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-talks");
  await expect(page.getByRole("heading", { name: "Разговоры (v4)", exact: true })).toBeVisible();
  await expect(page.getByText("Никто не ждёт ответа.", { exact: true })).toBeVisible();
  // Скорость ответа бота (062): карточка есть; цифра или «ещё не отвечал» — по данным сида.
  await expect(
    page.getByRole("heading", { name: "Скорость ответа бота, 7 дней", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Деньги пришли", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** Ctrl+K на странице v4 ищет в базе v4: товар по названию открывает «Каталог (v4)». */
test("Ctrl+K v4: товар по названию ведёт в каталог v4", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i !== 0, "клавиатура — проект desktop");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-today");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Быстрый поиск", exact: true });
  await dialog.getByRole("textbox").fill(F.V4T_PRODUCT_TITLE.slice(0, 4));
  const hit = dialog.getByRole("button").filter({ hasText: F.V4T_PRODUCT_TITLE });
  await expect(hit.first()).toBeVisible();
  await hit.first().click();
  await expect(page).toHaveURL(/\/admin\/v4-catalog$/);
  expect(errors).toEqual([]);
});

/** Тихие часы (057): продавец ставит 22 → 8 на странице «ИИ-продавец (v4)», после перезагрузки они на месте. */
test("тихие часы v4: сохраняются и видны после перезагрузки", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-seller");
  await expect(page.getByText("Тихие часы и отпуск", { exact: true })).toBeVisible();
  await page.getByLabel("Тишина с (час)", { exact: true }).selectOption("22");
  await page.getByLabel("до (час)", { exact: true }).selectOption("8");
  // Карточка тихих часов стоит над анкетой: её «Сохранить» — первая на странице.
  await page.getByRole("button", { name: "Сохранить", exact: true }).first().click();
  await expect(page.getByText("Сохранено.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Тишина с (час)", { exact: true })).toHaveValue("22");
  await expect(page.getByLabel("до (час)", { exact: true })).toHaveValue("8");
  expect(errors).toEqual([]);
});

/** Быстрые ответы (059): продавец добавляет заготовку в «Разговорах», она в списке; удаляет — её нет. */
test("быстрые ответы v4: добавить и удалить", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-talks");
  await expect(page.getByText("Быстрые ответы", { exact: true })).toBeVisible();
  await page.getByLabel("Заголовок", { exact: true }).fill("Сроки");
  await page.getByLabel("Текст ответа", { exact: true }).fill("Отправляем на следующий день.");
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(page.getByText("Отправляем на следующий день.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(page.getByText("Быстрых ответов пока нет.", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
