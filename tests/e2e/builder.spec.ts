import { expect, test, type Page } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/** Конструктор «Свой бот», этап 3: готовый бот без ИИ, правка схемы, проба в телефоне, запуск. */
async function login(page: Page, username: string) {
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(F.BUILDER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test("готовый бот «Заявки»: правка текста, проба в телефоне, данные и запуск", async ({
  page,
}, info) => {
  const errors = await watch(page);
  const mine = F.BUILDER_SHOPS[info.project.name as keyof typeof F.BUILDER_SHOPS];
  await login(page, mine.login);
  await page.goto("/admin/builder");
  await expect(page.getByRole("heading", { name: "Свой бот", exact: true })).toBeVisible();
  // Бесплатная неделя: ИИ закрыт, готовые боты открыты.
  await expect(page.getByText(/ИИ в конструкторе откроется сразу после перехода/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Собрать с ИИ", exact: true })).toBeDisabled();
  await page.screenshot({ path: info.outputPath("builder-start.png"), fullPage: true });

  const card = page.locator("div.rounded-lg", { hasText: "Что случилось, фото, адрес" });
  await card.getByRole("button", { name: "Взять", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Схема", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Шаги", exact: true })).toBeVisible();

  // Проба в телефоне идёт по схеме без базы.
  await page.getByRole("button", { name: "Начать разговор", exact: true }).click();
  // Текст приветствия есть и в списке шагов, и в поле правки: ищем реплику в телефоне.
  await expect(
    page.locator("div.whitespace-pre-wrap", {
      hasText: "Здравствуйте! Опишите поломку, и мастер свяжется с вами.",
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Оставить заявку", exact: true }).first().click();
  await expect(page.getByText("Что случилось?", { exact: true }).last()).toBeVisible();

  // Правка приветствия: телефон сразу говорит новым текстом, после «Сохранить» — сервер.
  const text = page.getByRole("textbox", { name: "Текст", exact: true });
  await text.fill("Добрый день! Опишите поломку.");
  await expect(page.getByText("Есть несохранённые изменения", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Сначала", exact: true }).click();
  await page.getByRole("button", { name: "Начать разговор", exact: true }).click();
  await expect(
    page.locator("div.whitespace-pre-wrap", { hasText: "Добрый день! Опишите поломку." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(
    page.getByText("Сохранено. Проверки пройдены заново.", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Текст", exact: true })).toHaveValue(
    "Добрый день! Опишите поломку.",
  );
  await page.screenshot({ path: info.outputPath("builder-scheme.png"), fullPage: true });

  await page.getByRole("tab", { name: "Данные", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Что записал бот", exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Запуск и версии", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Всё готово к запуску", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Бот ещё ни разу не запускался.", { exact: true })).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Запустить", exact: true }).click();
  await expect(page.getByText(/^Бот запущен, версия 1\./)).toBeVisible();
  await expect(page.getByText("Работает, версия 1", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("builder-launch.png"), fullPage: true });

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("бот с пустого листа: шаги руками, проба в телефоне, таблица и запуск", async ({
  page,
}, info) => {
  const errors = await watch(page);
  const mine = F.BUILDER_BLANK[info.project.name as keyof typeof F.BUILDER_BLANK];
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await login(page, mine.login);
  await page.goto("/admin/builder");
  await button("Собрать самому").click();
  await expect(page.getByRole("heading", { name: "Шаги", exact: true })).toBeVisible();
  // Пустой лист сразу предлагает первый шаг.
  await shot("own-1-palette");
  await page.getByRole("button", { name: /^Запись на время/ }).click();
  await shot("own-2-booking");
  await page.getByRole("button", { name: /^Сообщение начало/ }).click();
  await page
    .getByRole("textbox", { name: "Текст", exact: true })
    .fill("Здравствуйте! Это студия растяжки.");
  await shot("own-3-hello");

  await button("Начать разговор").click();
  await expect(
    page.locator("div.whitespace-pre-wrap", { hasText: "Здравствуйте! Это студия растяжки." }),
  ).toBeVisible();
  // Клиент нажимает кнопку, которую поставили руками.
  await page.getByRole("button", { name: "Записаться", exact: true }).last().click();
  await expect(page.getByText("Что вас интересует?", { exact: true }).last()).toBeVisible();
  await shot("own-4-phone");
  await button("Сохранить").click();
  await expect(
    page.getByText("Сохранено. Проверки пройдены заново.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Данные", exact: true }).click();
  await shot("own-5-data");
  await page.getByRole("tab", { name: "Запуск и версии", exact: true }).click();
  await shot("own-6-launch");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("без открытого раздела страница конструктора уводит на обзор", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "один магазин на оба проекта");
  const errors = await watch(page);
  await login(page, F.BUILDER_OFF.login);
  await page.goto("/admin/builder");
  await expect(page).toHaveURL(/\/admin$/);
  expect(errors).toEqual([]);
});
