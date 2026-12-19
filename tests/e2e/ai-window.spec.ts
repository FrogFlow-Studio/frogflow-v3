import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * ИИ-окно магазина (Яков 19.12): у магазина с ИИ-балансом окно открывается само
 * при входе; помощник вызывает функции админки под сессией продавца, а удаление
 * выполняется только после «Да»; запись можно отменить кнопкой «↩ Отменить».
 */
test("ИИ-окно: открывается при входе, читает и удаляет после «Да»", async ({
  page,
  request,
}, info) => {
  const mine = F.AIWIN_PROMOS[info.project.name as keyof typeof F.AIWIN_PROMOS];
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.AIWIN_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.AIWIN_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  const win = page.getByRole("dialog", { name: "ИИ-помощник магазина", exact: true });
  await expect(win).toBeVisible();
  const box = win.getByPlaceholder("Например: покажи вчерашние заказы", { exact: true });

  // Чтение: промокод магазина пришёл из настоящей функции админки.
  await box.fill(F.AIWIN_ASK_LIST);
  await win.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(win.getByText(/^Промокоды: .+\.$/)).toContainText(mine.code);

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

  // Закрытое окно второй раз за вход само не открывается.
  await win.getByRole("button", { name: "Закрыть", exact: true }).click();
  await page.reload();
  await expect(win).toHaveCount(0);
  await expect(page.getByRole("button", { name: "ИИ-помощник", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

/** ИИ-окно пульта: открывается кнопкой, помощник читает карточку клиента функцией пульта. */
test("ИИ-окно пульта: помощник читает карточку клиента", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/operator/login");
  await page.locator('input[name="username"]').fill(F.OPERATOR_LOGIN);
  await page.locator('input[name="password"]').fill(F.OPERATOR_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/operator$/);
  // В сиде «открывать при входе» выключено (seed/operator.ts) — открываем кнопкой.
  await page.getByRole("button", { name: "ИИ-помощник", exact: true }).click();
  const win = page.getByRole("dialog", { name: "ИИ-помощник оператора", exact: true });
  await expect(win.getByText(/^Сегодня \$\d+\.\d\d из \$5\./)).toBeVisible();
  await win
    .getByPlaceholder("Например: у кого кончается подписка на этой неделе", { exact: true })
    .fill(F.AIWIN_ASK_CLIENTS);
  await win.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(
    win.getByText(`В пульте есть магазин «${F.AIWIN_SHOP_NAME}».`, { exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
