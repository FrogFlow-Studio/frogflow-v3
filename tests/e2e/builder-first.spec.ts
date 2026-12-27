import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

test.use({ actionTimeout: 8000 });

/** Человек впервые открыл конструктор: отвечает, что должен делать бот, и заполняет по вопросу. */
test("первая сборка: цели, вопросы, подсказки, статья и занятое место", async ({ page }, info) => {
  test.setTimeout(90_000);
  const mine = F.BUILDER_FIRST[info.project.name as keyof typeof F.BUILDER_FIRST];
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const errors = await watch(page);
  page.on("dialog", (d) => void d.accept());

  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(mine.login);
  await page.locator('input[name="password"]').fill(F.BUILDER_PASSWORD);
  await button("Войти").click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/builder");
  await expect(button("Собрать бота")).toBeDisabled();
  await shot("goals-1-start");
  await page.getByLabel("Записывать на время").check();
  await page.getByLabel("Принимать оплату").check();
  await page.getByLabel("Отвечать на вопросы").check();
  await button("Собрать бота").click();

  // Приветствие правят, и телефон рядом тут же здоровается по-новому.
  await expect(page.getByText("Вопрос 1 из 5", { exact: true })).toBeVisible();
  await page.getByLabel("Как бот поздоровается?").fill("Привет! Это студия Айны.");
  await expect(page.getByText("Привет! Это студия Айны.", { exact: true }).last()).toBeVisible();
  await shot("goals-2-hello");
  await button("Дальше").click();

  await expect(button("Заполнить позже")).toBeVisible();
  await page.getByLabel("Название", { exact: true }).fill("Маникюр");
  await page.getByLabel("Цена", { exact: true }).fill("7000");
  await shot("goals-3-services");
  await button("Дальше").or(button("Заполнить позже")).click();
  // Второй вопрос пропускаем: проводник вернёт к нему в конце.
  const faq = page.getByRole("heading", { name: "О чём вас чаще всего спрашивают?", exact: true });
  await expect(faq).toBeVisible();
  await button("Заполнить позже").click();
  await expect(
    page.getByRole("heading", { name: "Когда вы работаете?", exact: true }),
  ).toBeVisible();
  await shot("goals-4-hours");
  await button("Дальше").click();
  await page.getByLabel("Куда клиент переводит деньги?").fill("Kaspi: +7 701 000 00 00, Айна");
  await shot("goals-5-pay");
  await button("Дальше").click();
  await expect(
    page.getByRole("heading", { name: "Осталось заполнить", exact: true }),
  ).toBeVisible();
  await shot("goals-6-left");

  // Перезагрузка возвращает туда же, ответы сохранены.
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  await page.reload();
  await button("О чём вас чаще всего спрашивают?").click();
  await page.getByLabel("Ответ", { exact: true }).first().fill("От 7 000 ₸");
  await button("Убрать строку").last().click();
  await shot("goals-7-faq");
  await button("Дальше").click();
  await button("Дальше").click();
  await button("Дальше").click();
  await expect(page.getByRole("heading", { name: "Бот собран", exact: true })).toBeVisible();
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  await shot("goals-8-built");
  await button("Записаться").click();
  await button("Маникюр").click();
  await shot("goals-9-try");

  // Вся схема рядом, и к вопросам можно вернуться.
  await button("Открыть всю схему бота").click();
  await expect(page.getByRole("tab", { name: "Схема", exact: true })).toBeVisible();
  await button("Вернуться к вопросам").click();
  await expect(page.getByText(/^Вопрос 1 из/)).toBeVisible();
  await button("Открыть всю схему бота").click();
  await button("Начать заново").click();
  await button("Начать с пустого листа").click();
  await expect(page.getByText("Первый бот: пять шагов", { exact: true })).toBeVisible();
  await shot("first-1-blank");

  // Статья открывается прямо из подсказки и на своём месте.
  await page.getByRole("link", { name: "Как собрать бота", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Первый бот", exact: true })).toBeVisible();
  await shot("first-2-help");

  await page.goto("/admin/builder?tab=launch");
  const room = page.getByText("Сколько места занято", { exact: true });
  await expect(room).toBeVisible();
  await expect(page.getByText(/из 300$/)).toBeVisible();
  await shot("first-3-room");

  // Передумал: берёт готового бота «Вечеринки» и проходит меню как клиент.
  await button("Начать заново").click();
  await page.getByText("Готовые примеры", { exact: true }).click();
  const card = page.locator("div.rounded-lg", { hasText: "Вечеринки" }).last();
  await card.getByRole("button", { name: "Взять", exact: true }).click();
  await button("Начать разговор").click();
  await button("Ближайшая вечеринка").last().click();
  await shot("first-4-party");

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});
