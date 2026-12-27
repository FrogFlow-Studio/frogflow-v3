import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

test.use({ actionTimeout: 8000 });

/** Расчёт заказа ставят руками, бот считает сумму; возврат и отчёт по деньгам — в панели. */
test("оплата: доставка, промокод и чаевые в расчёте, возврат, отчёт", async ({ page }, info) => {
  test.setTimeout(60_000);
  const mine = F.BUILDER_PAY[info.project.name as keyof typeof F.BUILDER_PAY];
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

  await button("Начать с пустого листа").click();
  await button("Показать все шаги").click();
  await page.getByRole("button", { name: /^Расчёт заказа/ }).click();
  await button("Добавить способ").click();
  await button("Добавить способ").click();
  await page.getByRole("spinbutton", { name: "Цена", exact: true }).last().fill("1500");
  await page.getByRole("checkbox", { name: /^Спрашивать промокод/ }).check();
  await page.getByRole("textbox", { name: /^Чаевые, %/ }).fill("5, 10");
  await page.getByRole("textbox", { name: /^Чаевые, %/ }).blur();
  await shot("pay-1-terms");

  await button("Начать разговор").click();
  await button("Оплатить").last().click();
  const say = async (text: string) => {
    await page.getByRole("textbox", { name: "Сообщение", exact: true }).fill(text);
    await button("Отправить").click();
  };
  await page
    .getByRole("button", { name: /^Доставка, 1\s500/ })
    .last()
    .click();
  await say("Абая 10");
  await button("Пропустить").last().click();
  await button("10%").last().click();
  // 5 000 + доставка 1 500 + чаевые 500.
  await expect(page.getByText(/7\s000/).last()).toBeVisible();
  await shot("pay-2-phone");
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();

  // Возврат перевода: продавец вернул сам, бот записывает и пишет клиенту.
  await page.goto("/admin/builder?tab=data");
  await expect(button("Оплаты, 2")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Вернуть деньги")).toHaveCount(2);
  await page
    .getByRole("row", { name: /12\s000/ })
    .getByRole("button", { name: "Вернуть деньги", exact: true })
    .click();
  await page.getByRole("textbox", { name: /^Сколько вернули/ }).fill("2000");
  await shot("pay-3-refund");
  await button("Записать возврат").click();
  await expect(page.getByText(/^Возврат записан/)).toBeVisible();
  const sent = (await (await page.request.get(`${F.STUB}/__e2e/telegram`)).json()) as Array<{
    token: string;
    body: { chat_id?: unknown; text?: string };
  }>;
  expect(
    sent.filter((m) => String(m.body.chat_id) === "500003002" && /2\s000/.test(m.body.text ?? ""))
      .length,
  ).toBeGreaterThan(0);

  await page.goto("/admin/builder?tab=report");
  await expect(page.getByRole("heading", { name: "Деньги", exact: true })).toBeVisible();
  await expect(page.getByText(/10\s000/).first()).toBeVisible();
  await shot("pay-4-report");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});
