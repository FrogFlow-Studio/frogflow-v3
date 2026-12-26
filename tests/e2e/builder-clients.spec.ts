import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

test.use({ actionTimeout: 8000 });

/** Клиенты, переписка, рассылка и отчёт «Своего бота» от входа до сообщения в Telegram. */
test("клиенты: переписка, метка, рассылка по метке, отчёт, удаление", async ({ page }, info) => {
  test.setTimeout(60_000);
  const mine = F.BUILDER_CLIENTS[info.project.name as keyof typeof F.BUILDER_CLIENTS];
  const token = info.project.name === "desktop" ? "7000009612" : "7000009613";
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const person = (name: string) => page.locator("main li").getByRole("button", { name });
  const sent = async (chat: number) => {
    const all = (await (await page.request.get(`${F.STUB}/__e2e/telegram`)).json()) as Array<{
      method: string;
      token: string;
      body: { chat_id?: unknown; text?: string; reply_markup?: unknown };
    }>;
    return all.filter((m) => m.token.startsWith(token) && String(m.body.chat_id) === String(chat));
  };
  const errors = await watch(page);
  page.on("dialog", (d) => void d.accept());

  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(mine.login);
  await page.locator('input[name="password"]').fill(F.BUILDER_PASSWORD);
  await button("Войти").click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/builder?tab=clients");
  await expect(page.getByText("Клиентов: 4", { exact: true })).toBeVisible();

  // Кто говорит с человеком, виден сразу; отбор по метке оставляет одного.
  await button("Говорят с вами").click();
  await expect(page.getByText("Клиентов: 1", { exact: true })).toBeVisible();
  await button("Все").click();
  await page.getByText("Отобрать клиентов", { exact: true }).click();
  await page.getByRole("combobox", { name: "Метка", exact: true }).selectOption("regular");
  await expect(page.getByText("Клиентов: 1", { exact: true })).toBeVisible();
  await expect(person("Марат")).toBeVisible();
  await shot("clients-1-filter");
  await page.getByRole("combobox", { name: "Метка", exact: true }).selectOption("");
  await expect(page.getByText("Клиентов: 4", { exact: true })).toBeVisible();

  // Переписка с фото, ответы словами; ответ уходит в Telegram, и клиент закреплён за тем, кто ответил.
  await person("Алия").click();
  const talk = page.getByRole("log", { name: "Переписка", exact: true });
  await expect(talk.getByText("А можно прийти вдвоём с мамой?", { exact: true })).toBeVisible();
  const photo = talk.getByRole("img", { name: "Фото клиента", exact: true });
  await expect
    .poll(() => photo.evaluate((x: HTMLImageElement) => x.naturalWidth))
    .toBeGreaterThan(0);
  await page
    .getByRole("textbox", { name: "Ответ клиенту", exact: true })
    .fill("Конечно, приходите вдвоём.");
  await button("Отправить").click();
  await expect(talk.getByText("Конечно, приходите вдвоём.", { exact: true })).toBeVisible();
  expect((await sent(500001001)).map((m) => m.body.text)).toEqual(["Конечно, приходите вдвоём."]);
  await expect(page.getByRole("combobox", { name: "Кто ведёт клиента", exact: true })).toHaveValue(
    mine.login,
  );
  await button("Постоянный").click();
  await expect(button("Постоянный")).toHaveAttribute("aria-pressed", "true");
  await shot("clients-2-card");
  await button("Вернуть боту").click();
  await expect(button("Вернуть боту")).toBeHidden();

  // Рассылка по метке: получат двое, каждый один раз, и повторный запуск никому не напишет снова.
  await page.goto("/admin/builder?tab=mail");
  await button("Написать рассылку").click();
  await button("Отправить клиентам").click();
  await expect(page.getByRole("alert")).toContainText("Напишите текст");
  await page
    .getByRole("textbox", { name: "Текст рассылки", exact: true })
    .fill("В пятницу занятие на крыше.");
  await button("Добавить кнопку").click();
  await page.getByRole("textbox", { name: "Надпись на кнопке 1", exact: true }).fill("Узнать цену");
  await page.getByLabel("Шаг для кнопки 1", { exact: true }).selectOption("sale");
  await page.getByRole("combobox", { name: "Метка", exact: true }).selectOption("regular");
  await expect(page.getByText("Получат: 2", { exact: true })).toBeVisible();
  await page.getByRole("switch", { name: "Не писать ночью", exact: true }).click();
  await shot("clients-3-mail");
  await button("Отправить клиентам").click();
  await expect(button("Написать рассылку")).toBeVisible();
  const cron = () =>
    page.request.get("/api/cron/broadcast", {
      headers: { authorization: "Bearer e2e-cron-secret-0000" },
    });
  await expect(async () => {
    expect((await cron()).ok()).toBe(true);
    await expect(page.getByText("Отправлена", { exact: true })).toBeVisible({ timeout: 6000 });
  }).toPass({ timeout: 25_000 });
  await cron();
  for (const chat of [500001001, 500001002])
    expect((await sent(chat)).filter((m) => m.body.text?.includes("на крыше"))).toHaveLength(1);
  for (const chat of [500001003, 500001004]) expect(await sent(chat)).toEqual([]);
  await shot("clients-4-mails");

  // Отчёт показывает, на каком вопросе уходят.
  await page.goto("/admin/builder?tab=report");
  await expect(page.getByText("Путь по боту", { exact: true })).toBeVisible();
  await expect(page.getByText("Дошли до конца здесь: 2", { exact: true })).toBeVisible();
  await expect(page.getByText("instagram", { exact: true })).toBeVisible();
  await shot("clients-5-report");

  // Стёртого клиента больше нет.
  await page.goto("/admin/builder?tab=clients");
  await person("Света").click();
  await button("Стереть все данные клиента").click();
  await expect(page.getByText("Клиентов: 3", { exact: true })).toBeVisible();
  await expect(person("Света")).toHaveCount(0);
  expect(errors).toEqual([]);
});
