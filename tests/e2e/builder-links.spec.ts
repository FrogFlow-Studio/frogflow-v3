import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

test.use({ actionTimeout: 8000 });

/** Связи «Своего бота»: событие с сайта доходит до клиента, бот ведёт группу и пишет в канал. */
test("связи: событие с сайта, заявки, группа, ключ, запись в канал", async ({ page }, info) => {
  test.setTimeout(60_000);
  const mine = F.BUILDER_LINKS[info.project.name as keyof typeof F.BUILDER_LINKS];
  const token = info.project.name === "desktop" ? "7000009618" : "7000009619";
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const box = (name: string) => page.getByRole("textbox", { name, exact: true });
  const fold = (name: string) => page.locator("summary").getByText(name, { exact: true });
  const saved = page.getByRole("status").filter({ hasText: /^Сохранено$/ });
  const sent = async (chat: string) => {
    const all = (await (await page.request.get(`${F.STUB}/__e2e/telegram`)).json()) as Array<{
      token: string;
      body: { chat_id?: unknown; text?: string; reply_markup?: unknown };
    }>;
    return all
      .filter((m) => m.token.startsWith(token) && String(m.body.chat_id) === chat)
      .map((m) => m.body);
  };
  const errors = await watch(page);
  page.on("dialog", (d) => void d.accept());

  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(mine.login);
  await page.locator('input[name="password"]').fill(F.BUILDER_PASSWORD);
  await button("Войти").click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/builder");

  // Событие: бот сам завёл сообщение, владелец вписал в него номер посылки.
  await fold("События с сайта и из CRM").click();
  await box("Например, order_sent").fill("order_sent");
  await button("Добавить событие").click();
  await box("Что пришлёт сервис: order_sent").fill("track");
  await box("Что пришлёт сервис: order_sent").blur();
  await box("Текст").fill("Посылка в пути, номер {event.track}");

  await fold("Бот в группе").click();
  await page.getByRole("checkbox", { name: "Здороваться с новичками", exact: true }).check();
  await page.getByRole("checkbox", { name: /^Проверять, что новичок/ }).check();
  await box("Слова через запятую: цена, прайс").fill("цена, прайс");
  await box("Что ответить").fill("Абонемент 24 000 ₸");
  await button("Добавить ответ").click();
  await expect(box("Ответ 1 в группе")).toHaveValue("Абонемент 24 000 ₸");

  await fold("Заявки в закрытый канал").click();
  await page.getByRole("checkbox", { name: "Отвечать на заявки", exact: true }).check();
  await expect(box("Текст")).toHaveValue(/join\.title/);
  await expect(saved).toBeVisible();
  await shot("links-1-scheme");

  // Запуск; ключ показан один раз, по нему сайт присылает событие, и клиент получает сообщение.
  await page.goto("/admin/builder?tab=launch");
  await button("Создать ключ").click();
  const key = (await page.getByLabel("Ключ связи", { exact: true }).textContent())!.trim();
  expect(key).toMatch(/^ffb_/);
  await button("Запустить").click();
  await expect(page.getByLabel("Прислать событие боту", { exact: true })).toContainText(
    "order_sent",
  );
  // Instagram: аккаунт подключён, магазин уступает канал; WhatsApp без тарифа не включить.
  const direct = page.getByRole("checkbox", { name: /^Instagram/ });
  await direct.click();
  await expect(direct).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^WhatsApp/ })).toBeDisabled();
  await fold("Чем эти каналы отличаются от Telegram").click();
  await shot("links-2-launch");
  const event = (auth: string) =>
    page.request.post(`/api/builder/${mine.id}`, {
      headers: { authorization: `Bearer ${auth}` },
      data: { event: "order_sent", chat_id: "500001002", id: "77", data: { track: "KZ-77" } },
    });
  expect((await event("ffb_wrong")).status()).toBe(401);
  expect(await (await event(key)).json()).toEqual({ ok: true, sent: 1 });
  expect(await (await event(key)).json()).toEqual({ ok: true, sent: 0 });
  expect((await sent("500001002")).map((m) => m.text)).toEqual(["Посылка в пути, номер KZ-77"]);
  await page.reload();
  await expect(page.getByText("Ключ создан.", { exact: true })).toBeVisible();
  await expect(page.getByText(key, { exact: true })).toHaveCount(0);

  // Запись в канале: кнопка ведёт в бота, второй раз то же самое не выходит.
  await page.goto("/admin/builder?tab=mail");
  await button("Написать рассылку").click();
  await box("Текст рассылки").fill("Открыли новую группу по утрам.");
  await button("Добавить кнопку").click();
  await box("Надпись на кнопке 1").fill("Записаться");
  await fold("Опубликовать в канале").click();
  await box("Канал или группа").fill("@yoga_morning");
  await button("Опубликовать").click();
  await expect(page.getByRole("link", { name: "Открыть запись", exact: true })).toHaveAttribute(
    "href",
    /^https:\/\/t\.me\/yoga_morning\/\d+$/,
  );
  await shot("links-3-channel");
  await button("Опубликовать").click();
  await expect(page.getByRole("alert")).toContainText("уже есть");
  const posts = await sent("@yoga_morning");
  expect(posts).toHaveLength(1);
  expect(JSON.stringify(posts[0]!.reply_markup)).toContain("https://t.me/e2e_builder");
  expect(errors).toEqual([]);
});
