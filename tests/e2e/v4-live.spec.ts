import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import * as F from "./fixtures.ts";

/**
 * Магазин на v4 через настоящие маршруты сборки (34.9): вебхук Telegram
 * `/api/telegram/<id>`, картинки `/api/img`, кроны `/api/v4/cron/*`. Схема v4 —
 * PGlite с миграциями, Telegram и Storage — подставные. Покупатель от /start до
 * реквизитов, заказ в книге v4; крон v4 видит магазин и шлёт продавцу уведомление.
 */

type Sent = { method: string; token: string; body: Record<string, unknown> };
type Button = { text: string; callback_data?: string; url?: string };

let updateId = Math.floor(Math.random() * 1e9) * 1000;

async function tg(request: APIRequestContext, update: Record<string, unknown>) {
  const secret = createHmac("sha256", F.WEBHOOK_SECRET)
    .update(`telegram:${F.V4L_SHOP_ID}`)
    .digest("hex");
  const res = await request.post(`/api/telegram/${F.V4L_SHOP_ID}`, {
    headers: { "x-telegram-bot-api-secret-token": secret },
    data: { update_id: ++updateId, ...update },
  });
  expect(res.status()).toBe(200);
}

const say = (request: APIRequestContext, buyer: number, text: string) =>
  tg(request, {
    message: {
      message_id: ++updateId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: buyer, type: "private", first_name: "Покупатель" },
      from: { id: buyer, is_bot: false, first_name: "Покупатель", language_code: "ru" },
      text,
    },
  });

const press = (request: APIRequestContext, buyer: number, data: string) =>
  tg(request, {
    callback_query: {
      id: `cb${++updateId}`,
      from: { id: buyer, is_bot: false, first_name: "Покупатель", language_code: "ru" },
      chat_instance: "e2e",
      data,
      message: {
        message_id: 1,
        date: Math.floor(Date.now() / 1000),
        chat: { id: buyer, type: "private" },
      },
    },
  });

async function sent(request: APIRequestContext, chatId: number): Promise<Sent[]> {
  const all = (await (await request.get(`${F.STUB}/__e2e/telegram`)).json()) as Sent[];
  return all.filter((s) => s.token === F.V4L_TOKEN && Number(s.body.chat_id) === chatId);
}

function buttons(s: Sent): Button[] {
  const raw = s.body.reply_markup;
  const markup = (typeof raw === "string" ? JSON.parse(raw) : raw) as
    { inline_keyboard?: Button[][] } | undefined;
  return markup?.inline_keyboard?.flat() ?? [];
}

const text = (s: Sent) => String(s.body.text ?? s.body.caption ?? "");

async function waitSent(
  request: APIRequestContext,
  chatId: number,
  after: number,
  match: (s: Sent) => boolean,
): Promise<Sent> {
  let hit: Sent | undefined;
  await expect
    .poll(
      async () => {
        hit = (await sent(request, chatId)).slice(after).find(match);
        return Boolean(hit);
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  return hit!;
}

async function v4(request: APIRequestContext, sql: string, params: unknown[] = []) {
  const res = await request.post(`${F.STUB}/__e2e/v4`, { data: { sql, params } });
  expect(res.status()).toBe(200);
  return (await res.json()) as Record<string, unknown>[];
}

const cron = (request: APIRequestContext, job: string) =>
  request.get(`/api/v4/cron/${job}`, { headers: { authorization: "Bearer e2e-cron-secret-0000" } });

test("v4 /api/img: фото товара магазина v4 отдаётся, чужой префикс — 404", async ({ request }) => {
  const key = Buffer.from(F.V4L_PHOTO).toString("base64url");
  const own = await request.get(`/api/img/${F.V4L_SHOP_ID}/${key}`);
  expect(own.status()).toBe(200);
  expect(own.headers()["content-type"]).toContain("image/png");
  expect((await own.body()).subarray(1, 4).toString()).toBe("PNG");
  // Тот же ключ под другим магазином: файла под его префиксом нет — не отдаём.
  const foreign = await request.get(`/api/img/${F.V4T_SHOP_IDS[0]}/${key}`);
  expect(foreign.status()).toBe(404);
});

test("v4 вебхук Telegram: от /start до реквизитов, заказ в книге v4", async ({ request }, info) => {
  const buyer = F.V4L_BUYERS[info.project.name];
  test.skip(!buyer, "свой покупатель только у проектов desktop и phone");

  let n = (await sent(request, buyer!)).length;
  await say(request, buyer!, "/start");
  const list = await waitSent(request, buyer!, n, (s) => text(s).includes(F.V4L_PRODUCT_TITLE));
  const open = buttons(list).find((b) => b.callback_data?.startsWith("open:"));
  expect(open, "в каталоге кнопка товара").toBeTruthy();

  n = (await sent(request, buyer!)).length;
  await press(request, buyer!, open!.callback_data!);
  const card = await waitSent(request, buyer!, n, (s) => text(s).includes("9900.00 KZT"));
  // Карточка с фото: адрес картинки ведёт на /api/img этого магазина.
  if (card.method === "sendPhoto")
    expect(String(card.body.photo)).toContain(`/api/img/${F.V4L_SHOP_ID}/`);

  // Дальше — по кнопкам, которые бот показал: «Купить», язык, страна, способ оплаты.
  const steps = ["offer:", "lang:ru", "country:KZ", "pay:transfer"];
  let last = card;
  for (let i = 0; i < steps.length * 2; i++) {
    const btn = buttons(last).find((b) => steps.some((p) => b.callback_data?.startsWith(p)));
    if (!btn) break;
    n = (await sent(request, buyer!)).length;
    await press(request, buyer!, btn.callback_data!);
    last = await waitSent(request, buyer!, n, () => true);
  }
  await expect
    .poll(async () => (await sent(request, buyer!)).some((s) => text(s).includes(F.V4L_KASPI)))
    .toBe(true);

  const orders = await v4(
    request,
    `select o.status from v4.orders o
       join v4.buyer_channels c on c.bot_id = o.bot_id and c.buyer_id = o.buyer_id
     where o.bot_id = $1 and c.channel = 'telegram' and c.external_id = $2`,
    [F.V4L_SHOP_ID, String(buyer)],
  );
  expect(orders.map((o) => o.status)).toEqual(["open"]);

  // Повтор того же апдейта (Telegram переслал) второго ответа не даёт.
  const again = {
    update_id: ++updateId,
    message: {
      message_id: updateId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: buyer, type: "private" },
      from: { id: buyer, is_bot: false, first_name: "Покупатель", language_code: "ru" },
      text: "/start",
    },
  };
  const secret = createHmac("sha256", F.WEBHOOK_SECRET)
    .update(`telegram:${F.V4L_SHOP_ID}`)
    .digest("hex");
  n = (await sent(request, buyer!)).length;
  for (let i = 0; i < 2; i++)
    expect(
      (
        await request.post(`/api/telegram/${F.V4L_SHOP_ID}`, {
          headers: { "x-telegram-bot-api-secret-token": secret },
          data: again,
        })
      ).status(),
    ).toBe(200);
  await waitSent(request, buyer!, n, (s) => text(s).includes(F.V4L_PRODUCT_TITLE));
  await new Promise((r) => setTimeout(r, 1500));
  expect((await sent(request, buyer!)).length).toBe(n + 1);
});

test("v4 вебхук: без подписи Telegram — 401, магазин не отвечает", async ({ request }) => {
  const before = (await (await request.get(`${F.STUB}/__e2e/telegram`)).json()) as Sent[];
  const res = await request.post(`/api/telegram/${F.V4L_SHOP_ID}`, {
    headers: { "x-telegram-bot-api-secret-token": "wrong" },
    data: { update_id: ++updateId, message: { message_id: 1, chat: { id: 1 }, text: "/start" } },
  });
  expect([401, 403]).toContain(res.status());
  const after = (await (await request.get(`${F.STUB}/__e2e/telegram`)).json()) as Sent[];
  expect(after.filter((s) => Number(s.body.chat_id) === 1)).toHaveLength(
    before.filter((s) => Number(s.body.chat_id) === 1).length,
  );
});

test("v4 кроны: без ключа 401, tick и jobs видят магазин v4", async ({ request }) => {
  expect((await request.get("/api/v4/cron/tick")).status()).toBe(401);
  expect((await cron(request, "nope")).status()).toBe(404);
  for (const job of ["tick", "jobs"]) {
    const res = await cron(request, job);
    expect(res.status(), job).toBe(200);
    const body = (await res.json()) as { job: string; results: { shops?: number } };
    expect(body.job).toBe(`v4:${job}`);
    expect(Number(body.results.shops ?? 0), job).toBeGreaterThanOrEqual(1);
  }
});

/** «Настройки» магазина на v4 (128): карточка CRM v4-линии сохраняет адрес в v4.crm_hooks. */
test("v4 «Настройки»: адрес CRM сохраняется в книге v4", async ({ page, request }, info) => {
  test.skip(info.project.name !== "desktop", "один магазин на прогон: адрес пишет один проект");
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4L_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.V4L_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  // Продавца магазина на v4 встречает «Сегодня (v4)».
  await expect(page).toHaveURL(/\/admin\/v4-today$/);

  await page.goto("/admin/settings#crm-v4");
  const card = page.locator("form").filter({ hasText: "Адрес вебхука" });
  await expect(card).toBeVisible();
  const url = "https://example.com/e2e-v4-crm";
  await card.getByPlaceholder("https://script.google.com/macros/s/…/exec").fill(url);
  await card.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();

  const rows = await v4(request, "select url from v4.crm_hooks where bot_id = $1", [F.V4L_SHOP_ID]);
  expect(rows.map((r) => r.url)).toEqual([url]);
  await page.reload();
  await expect(page.getByPlaceholder("https://script.google.com/macros/s/…/exec")).toHaveValue(url);
});

/**
 * «Каталог (v4)» (152, 153): файл с категорией и раздел с товаром. Основной товар
 * магазина в раздел не кладём: сценарий Telegram ждёт его в общем списке.
 */
test("v4 «Каталог»: файл с категорией и раздел с товаром", async ({ page, request }, info) => {
  test.skip(info.project.name !== "desktop", "один магазин на прогон: каталог пишет один проект");
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4L_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.V4L_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/v4-today$/);

  await page.goto("/admin/v4-catalog");
  // Файл: новый товар в новом разделе; предпросмотр называет раздел.
  await page.locator('input[type="file"]').setInputFiles({
    name: "catalog.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Название;Цена;Категория\nЭклер e2e;700;Десерты e2e\n"),
  });
  await expect(page.getByText("Десерты e2e").first()).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Применить импорт", exact: true }).click();
  await expect(page.getByText(/Готово: создано 1/)).toBeVisible();
  const rows = await v4(
    request,
    "select c.name from v4.products p join v4.categories c on c.id = any (p.category_ids) where p.bot_id = $1 and p.title = 'Эклер e2e'",
    [F.V4L_SHOP_ID],
  );
  expect(rows.map((r) => r.name)).toEqual(["Десерты e2e"]);

  // Раздел руками и товар в нём.
  await page.reload();
  await page.getByLabel("Название раздела", { exact: true }).fill("Пирожные");
  await page.getByRole("button", { name: "Добавить раздел", exact: true }).click();
  await expect(page.getByText(/📁 Пирожные · 0/)).toBeVisible();
  await page.getByLabel("Выберите раздел", { exact: true }).selectOption({ label: "Пирожные" });
  await page.getByRole("checkbox", { name: "Эклер e2e", exact: true }).check();
  const section = page
    .locator("div")
    .filter({ has: page.getByLabel("Выберите раздел", { exact: true }) })
    .last();
  await section.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  await expect(page.getByText(/📁 Пирожные · 1/)).toBeVisible();
});
