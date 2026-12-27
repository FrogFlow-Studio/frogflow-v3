import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

test.use({ actionTimeout: 8000 });

/** Заявка идёт от «новая» до «готово» в панели, клиент узнаёт об этом от бота. */
test("данные: доска, статус с сообщением, своя строка, файл, вид", async ({ page }, info) => {
  test.setTimeout(60_000);
  const mine = F.BUILDER_ROWS[info.project.name as keyof typeof F.BUILDER_ROWS];
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  const box = (name: string) => page.getByRole("combobox", { name, exact: true });
  const lane = (name: string) => page.getByRole("region", { name, exact: true });
  const table = page.locator("main table");
  const told = async (chat: number) => {
    const all = (await (await page.request.get(`${F.STUB}/__e2e/telegram`)).json()) as Array<{
      token: string;
      body: { chat_id?: unknown; text?: string };
    }>;
    const token = info.project.name === "desktop" ? "7000009614" : "7000009615";
    return all
      .filter((m) => m.token.startsWith(token) && String(m.body.chat_id) === String(chat))
      .map((m) => m.body.text);
  };
  const errors = await watch(page);
  page.on("dialog", (d) => void d.accept());

  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(mine.login);
  await page.locator('input[name="password"]').fill(F.BUILDER_PASSWORD);
  await button("Войти").click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/builder?tab=data");
  await expect(button("Заявки, 3")).toBeVisible();
  await expect(table.getByText("Молния на куртке", { exact: true })).toBeVisible();
  await expect(table.getByText(/^8\s000$/)).toBeVisible();
  const photo = table.getByRole("img", { name: "Открыть файл", exact: true });
  await expect
    .poll(() => photo.evaluate((x: HTMLImageElement) => x.naturalWidth))
    .toBeGreaterThan(0);
  await shot("rows-1-table");

  // Розыгрыш: победитель случайный, выпавший второй раз не выпадает.
  await button("Розыгрыш").click();
  const draw = page.getByRole("region", { name: "Розыгрыш", exact: true });
  await draw.getByRole("button", { name: "Выбрать победителя", exact: true }).click();
  await expect(draw.getByRole("listitem")).toHaveCount(1);
  await draw.getByRole("button", { name: "Выбрать ещё одного", exact: true }).click();
  await expect(draw.getByRole("listitem")).toHaveCount(2);
  const won = await draw.getByRole("listitem").allInnerTexts();
  expect(won[0]!.replace(/^1\./, "")).not.toBe(won[1]!.replace(/^2\./, ""));
  // Статус назван словом, а не кодом из базы.
  expect(won.join(" ")).not.toMatch(/\b(new|work|done)\b/);
  await shot("rows-1-draw");
  await draw.getByRole("button", { name: "Закрыть", exact: true }).click();

  // Доска: меняем статус, бот пишет клиенту словами из статуса, один раз.
  await button("Показать доской").click();
  await expect(lane("В работе").getByText("Марат", { exact: true })).toBeVisible();
  await lane("В работе")
    .getByRole("combobox", { name: "Статус", exact: true })
    .selectOption("done");
  await expect(lane("Готово").getByText("Марат", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("бот пишет клиенту");
  expect(await told(500002002)).toEqual(["Марат, готово. Можно забирать!"]);
  await shot("rows-2-board");

  // Вид запоминается под своим именем.
  await button("Сохранить вид").click();
  await field("Название вида").fill("Моя доска");
  await button("Сохранить").click();
  await expect(button("Моя доска")).toBeVisible();
  await button("Сбросить").click();
  await expect(table).toBeVisible();

  // Клиент позвонил: строку заводят руками, сумма считается сама.
  await button("Добавить строку").click();
  await field("Имя").fill("Звонок Ерлан");
  await field("Часы").fill("3");
  await field("Цена часа").fill("5000");
  await box("Статус").selectOption("work");
  await shot("rows-3-form");
  await button("Сохранить").click();
  await expect(table.getByText(/^15\s000$/)).toBeVisible();
  await expect(button("Заявки, 4")).toBeVisible();

  // Файл: хорошие строки входят, плохая названа до записи.
  await button("Загрузить из Excel").click();
  await page.locator('main input[type="file"]').setInputFiles({
    name: "zayavki.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Имя;Часы\nДана;2\nОлжас;много\n"),
  });
  await expect(
    page.getByText("Строка 3, «Часы»: не подходит «много»", { exact: true }),
  ).toBeVisible();
  await shot("rows-4-import");
  await button("Загрузить строк: 1").click();
  await expect(table.getByText("Дана", { exact: true })).toBeVisible();

  // Поиск, отбор и удаление.
  await page.getByRole("searchbox", { name: "Найти в таблице", exact: true }).fill("ерлан");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await table.getByRole("button", { name: "Открыть", exact: true }).click();
  await button("Убрать строку").click();
  await expect(page.getByText("Ничего не нашлось.", { exact: false })).toBeVisible();
  await button("Сбросить").click();
  await box("Отбор: Статус").selectOption("done");
  await expect(table.locator("tbody tr")).toHaveCount(2);

  // Из строки в карточку клиента.
  await table
    .getByRole("row", { name: /Марат/ })
    .getByRole("button", { name: "Открыть", exact: true })
    .click();
  await button("Карточка клиента").click();
  await expect(page.getByRole("log", { name: "Переписка", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
