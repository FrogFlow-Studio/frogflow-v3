import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/** «Внешний вид бота»: продавец меняет языки, приветствие и кнопки, видит их в телефоне, правка сохраняется. */
test("внешний вид бота: языки, приветствие, кнопки и своя кнопка", async ({ page }, info) => {
  const errors = await watch(page);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.LOOK_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.LOOK_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/bot-look");
  await expect(page.getByRole("heading", { name: "Внешний вид бота", exact: true })).toBeVisible();
  const menu = page.getByTestId("look-menu");
  const save = page.getByRole("button", { name: "Сохранить", exact: true });
  await expect(menu.getByRole("button").first()).toHaveText("📚 Каталог");
  await expect(save).toBeDisabled();
  await shot("before");

  // Языки: остаются казахский и русский.
  await page.getByRole("checkbox", { name: /English/ }).uncheck();
  await page.getByRole("checkbox", { name: /zbekcha/ }).uncheck();
  await expect(page.getByTestId("look-languages").getByText(/English/)).toHaveCount(0);

  await page
    .getByLabel("Приветствие", { exact: true })
    .fill("Добро пожаловать в {shop}! Подберём аромат под ваш вкус.");
  await expect(
    page.getByTestId("look-phone").getByText(`Добро пожаловать в ${F.LOOK_SHOP_NAME}!`),
  ).toBeVisible();

  // Нажатие на кнопку в телефоне ведёт к её полю.
  await menu.getByRole("button", { name: "📚 Каталог", exact: true }).click();
  const catalog = page.getByLabel("Название кнопки «📚 Каталог»", { exact: true });
  await expect(catalog).toBeFocused();
  await catalog.fill("🌸 Все ароматы");
  await page.getByRole("button", { name: "Скрыть: 📖 Инструкция", exact: true }).click();
  await page.getByRole("button", { name: "Добавить свою кнопку", exact: true }).click();
  await page.getByLabel("Название", { exact: true }).fill("📍 Где мы");
  await page.getByLabel(/^Что бот ответит/).fill("Алматы, Абая 10. Каждый день с 10 до 21.");
  await page.getByLabel("Ссылка под ответом, если нужна", { exact: true }).fill("2gis.kz/almaty");
  await expect(menu.getByRole("button", { name: "🌸 Все ароматы", exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: "📍 Где мы", exact: true })).toBeVisible();
  await shot("after");
  await page.getByTestId("look-phone").scrollIntoViewIfNeeded();
  await shot("phone");
  await save.click();
  await expect(page.getByRole("status")).toContainText("Сохранено.");

  await page.reload();
  await expect(menu.getByRole("button", { name: "🌸 Все ароматы", exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: "📖 Инструкция", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Ссылка под ответом, если нужна", { exact: true })).toHaveValue(
    "https://2gis.kz/almaty",
  );
  await page.goto("/admin/bot-preview");
  await expect(page.getByText("🌸 Все ароматы", { exact: true })).toBeVisible();
  await expect(page.locator("main option", { hasText: "Қазақша" })).toHaveCount(1);
  await expect(page.locator("main option", { hasText: "English" })).toHaveCount(0);

  // Одинаковые названия не сохраняются, ошибка — понятной фразой.
  await page.goto("/admin/bot-look");
  await page.getByLabel(/^Название кнопки «🔍/).fill("🌸 Все ароматы");
  await save.click();
  await expect(page.getByText(/уже есть у другой кнопки/)).toBeVisible();
  await page.getByRole("button", { name: "Отменить изменения", exact: true }).click();

  await page.getByRole("button", { name: "Вернуть стандартное меню", exact: true }).click();
  await save.click();
  await expect(page.getByRole("status")).toContainText("Сохранено.");
  await expect(menu.getByRole("button", { name: "📖 Инструкция", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
