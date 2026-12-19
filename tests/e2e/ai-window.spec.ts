import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * ИИ-помощник магазина (Яков 19.12): у магазина с ИИ-балансом вход ведёт на
 * страницу помощника, он же первый пункт меню; помощник вызывает функции админки под сессией продавца, а удаление
 * выполняется только после «Да»; запись можно отменить кнопкой «↩ Отменить».
 */
test("ИИ-помощник: страница входа, читает, отменяет и удаляет после «Да»", async ({
  page,
  request,
}, info) => {
  const mine = F.AIWIN_PROMOS[info.project.name as keyof typeof F.AIWIN_PROMOS];
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.AIWIN_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.AIWIN_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  // Магазин с ИИ-балансом попадает при входе на страницу помощника.
  await expect(page).toHaveURL(/\/admin\/assistant$/);
  const win = page.getByRole("region", { name: "ИИ-помощник магазина", exact: true });
  await expect(win).toBeVisible();
  const box = win.getByRole("textbox", { name: "ИИ-помощник магазина", exact: true });
  // Стартовый экран (макет 19.12): вопрос с именем магазина, сводка и подсказки;
  // подсказка не отправляется сама, а встаёт в строку ввода для правки.
  await expect(win.getByRole("heading", { level: 1 })).toContainText(
    `Что сделать в магазине «${F.AIWIN_SHOP_NAME}»?`,
  );
  await expect(win.getByRole("heading", { name: "Сейчас в магазине", exact: true })).toBeVisible();
  await win.getByRole("button", { name: "Измени цену товара", exact: true }).click();
  await expect(box).toHaveValue("Измени цену товара ");
  await expect(box).toBeFocused();

  // Чтение: промокод магазина пришёл из настоящей функции админки.
  await box.fill(F.AIWIN_ASK_LIST);
  await win.getByRole("button", { name: "Отправить", exact: true }).click();
  // Ход идёт потоком (шаг 1 развития): пока модель думает, видно, что помощник уже сделал.
  await expect(win.getByRole("status")).toContainText("Смотрю данные");
  await expect(win.getByText(/^Промокоды: .+\.$/)).toContainText(mine.code);
  // Запрос к модели — потоком и с запасной моделью на случай отказа.
  const asked = (
    (await (await request.get(`${F.STUB}/__e2e/anthropic`)).json()) as {
      stream?: boolean;
      fallbacks?: unknown;
      tools?: { name: string }[];
    }[]
  ).filter((r) => r.tools?.some((x) => x.name === "call_function"));
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every((r) => r.stream === true && r.fallbacks === "default")).toBe(true);
  // Ответ блоками (этап 3): таблица с кодом и ссылка на раздел «Скидки».
  const table = win.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "Код", exact: true })).toBeVisible();
  await expect(table.getByRole("cell", { name: mine.code, exact: true })).toBeVisible();
  await expect(win.getByRole("link", { name: "Скидки →", exact: true })).toHaveAttribute(
    "href",
    "/admin/discounts",
  );

  // Запись с откатом: выключил — кнопка «↩ Отменить» возвращает как было.
  const active = async () =>
    (
      (await (await request.get(`${F.STUB}/__e2e/tables/promo_codes`)).json()) as {
        id: string;
        is_active: boolean;
      }[]
    ).find((r) => r.id === mine.id)?.is_active;
  await box.fill(F.AIWIN_ASK_OFF + mine.code);
  await win.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(win.getByText("Выключил промокод.", { exact: true })).toBeVisible();
  expect(await active()).toBe(false);
  await win.getByRole("button", { name: "↩ Отменить", exact: true }).click();
  await expect(win.getByText("Отменено — вернул как было.", { exact: true })).toBeVisible();
  expect(await active()).toBe(true);

  // Удаление — предложение под «Да»; до нажатия промокод на месте.
  await box.fill(F.AIWIN_ASK_DELETE + mine.code);
  await win.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(win.getByText("Удалю промокод — нажмите «Да».", { exact: true })).toBeVisible();
  const promos = async () =>
    ((await (await request.get(`${F.STUB}/__e2e/tables/promo_codes`)).json()) as { id: string }[])
      .map((r) => r.id)
      .filter((id) => id === mine.id);
  expect(await promos()).toHaveLength(1);
  await win.getByRole("button", { name: "Да", exact: true }).click();
  await expect(win.getByText("Готово.", { exact: true })).toBeVisible();
  expect(await promos()).toHaveLength(0);

  // «Обзор» второй раз за вход на помощника не уводит; помощник — первый пункт меню.
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin$/);
  // На телефоне боковое меню за «Ещё» — там пункт тот же (AdminNavLinks).
  if (info.project.name === "desktop")
    await page.getByRole("link", { name: "✨ ИИ-помощник", exact: true }).click();
  else await page.goto("/admin/assistant");
  await expect(page).toHaveURL(/\/admin\/assistant$/);
  // Разговор пережил переход по страницам (хранится в браузере), «Новый разговор» — снова стартовый экран.
  await expect(win.getByText("Выключил промокод.", { exact: true })).toBeVisible();
  // Разговор хранится на сервере (шаг 4): браузер забыл всё — разговор на месте.
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload();
  await expect(win.getByText("Выключил промокод.", { exact: true })).toBeVisible();
  await win.getByRole("button", { name: "Новый разговор", exact: true }).click();
  await expect(win.getByRole("heading", { name: "Можно попросить", exact: true })).toBeVisible();
  await page.reload();
  await expect(win.getByRole("heading", { name: "Можно попросить", exact: true })).toBeVisible();
  // Журнал помощника (шаг 3 развития): удаление после «Да» — в журнале, без кнопки отмены;
  // отменённое выключение промокода из журнала ушло.
  const journal = win.getByRole("region", { name: "Журнал помощника", exact: true });
  // Телефон и компьютер идут под одним продавцом: строк с удалением может быть две.
  const deleted = journal.getByRole("listitem").filter({ hasText: "Удалил промокод" }).first();
  await expect(deleted).toBeVisible();
  await expect(deleted).toContainText("без отмены");
  await expect(journal.getByRole("button", { name: "↩ Отменить", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** ИИ-помощник пульта: открывается пунктом меню, помощник читает карточку клиента функцией пульта. */
test("ИИ-помощник пульта: помощник читает карточку клиента", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/operator/login");
  await page.locator('input[name="username"]').fill(F.OPERATOR_LOGIN);
  await page.locator('input[name="password"]').fill(F.OPERATOR_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/operator$/);
  // В сиде «открывать при входе» выключено (seed/operator.ts) — открываем пунктом меню.
  await page.getByRole("link", { name: "✨ ИИ-помощник", exact: true }).click();
  await expect(page).toHaveURL(/\/operator\/assistant$/);
  const win = page.getByRole("region", { name: "ИИ-помощник оператора", exact: true });
  await expect(
    win.getByRole("heading", { name: /^Помощник сегодня: \$\d+\.\d\d из \$5$/ }),
  ).toBeVisible();
  // Разговор оператора один на все устройства (шаг 4): телефон и компьютер в e2e
  // идут под одним оператором, поэтому на экране может быть и прошлый ответ.
  await win
    .getByRole("textbox", { name: "ИИ-помощник оператора", exact: true })
    .fill(F.AIWIN_ASK_CLIENTS);
  await win.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(
    win.getByText(`В пульте есть магазин «${F.AIWIN_SHOP_NAME}».`, { exact: true }).last(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
