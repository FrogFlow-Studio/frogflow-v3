import { expect, test } from "@playwright/test";

test.use({ actionTimeout: 8000 });

test("страница конструктора: живой бот продаёт билет, кнопка ведёт в «Свой бот»", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/for/builder");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Соберите своего бота");
  const chat = page.getByRole("log", { name: "Разговор с ботом", exact: true });
  await chat.getByRole("button", { name: "Купить билет", exact: true }).click();
  await chat.getByRole("button", { name: "Концерт на крыше", exact: true }).click();
  const write = page.getByRole("textbox", { name: "Сообщение", exact: true });
  await write.fill("Гость");
  await write.press("Enter");
  await page.getByRole("button", { name: "Отправить номер", exact: true }).click();
  await chat.getByRole("button", { name: "Перевод сделан", exact: true }).click();
  await expect(chat.getByText("Вам в Telegram", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("site-owner.png"), fullPage: true });
  await chat.getByRole("button", { name: "Деньги пришли", exact: true }).click();
  await expect(chat.locator("svg")).toBeVisible();
  await page.screenshot({ path: info.outputPath("site-ticket.png"), fullPage: true });
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBeLessThanOrEqual(0);
  await page.getByRole("link", { name: "Собрать своего бота", exact: true }).first().click();
  await expect(page).toHaveURL(/vertical=builder/);
  await expect(page.locator('select[name="vertical"]')).toHaveValue("builder");
  expect(errors).toEqual([]);
});
