import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { completeLanguageDelivery } from "./orders";

// Кнопка выбора языка файла приходит от покупателя — её можно подделать.
const BOT = "b41a34cb-7944-441b-8f71-503184fc0f1f";

function shop(order: Record<string, unknown>, delivered: string | null) {
  const db = fakeDb();
  db.tables.orders = [
    {
      id: 7,
      bot_id: BOT,
      telegram_id: 55,
      status: "delivering",
      total: 1000,
      currency: "KZT",
      delivery_lang_choice: null,
      ...order,
    },
  ];
  db.tables.order_items = [
    {
      id: "it1",
      order_id: 7,
      name_snapshot: "Прописи",
      delivered_language: delivered,
      material_files_by_lang: {
        ru: [{ path: `${BOT}/ru.pdf`, name: "ru.pdf" }],
        kk: [{ path: `${BOT}/kk.pdf`, name: "kk.pdf" }],
      },
    },
  ];
  const ctx = {
    tenant: { id: BOT, modules: { multi_language: true }, settings: {} },
    db,
  } as unknown as TenantContext;
  return ctx;
}

const pick = (ctx: TenantContext, lang: "ru" | "kk", send = vi.fn(async () => "sent" as const)) =>
  completeLanguageDelivery(ctx, { orderId: 7, itemId: "it1", lang, telegramId: 55 }, send);

describe("выбор языка файла", () => {
  it("неоплаченный, отклонённый или возвращённый заказ — файлов нет", async () => {
    for (const status of ["awaiting_payment", "awaiting_confirmation", "rejected", "refunded"]) {
      const send = vi.fn(async () => "sent" as const);
      expect((await pick(shop({ status }, null), "ru", send)).status).toBe("not_found");
      expect(send).not.toHaveBeenCalled();
    }
  });

  it("оплачен один язык — второй по кнопке не выдаётся", async () => {
    const send = vi.fn(async () => "sent" as const);
    expect((await pick(shop({}, "ru"), "kk", send)).status).toBe("already");
    expect((await pick(shop({ status: "delivered" }, "ru"), "kk", send)).status).toBe("already");
    expect(send).not.toHaveBeenCalled();
  });

  it("чужой покупатель — как нет заказа", async () => {
    const ctx = shop({ telegram_id: 99 }, null);
    expect((await pick(ctx, "ru")).status).toBe("not_found");
  });
});

describe("выбор языка на странице заказа (Instagram, WhatsApp, сайт)", () => {
  const viaPage = (
    ctx: TenantContext,
    lang: "ru" | "kk",
    send: Parameters<typeof completeLanguageDelivery>[2],
  ) => completeLanguageDelivery(ctx, { orderId: 7, itemId: "it1", lang, viaOrderPage: true }, send);

  it("выдаёт только выбранный язык и закрывает заказ", async () => {
    const ctx = shop({ platform: "instagram" }, null);
    const send = vi.fn(async () => "sent" as const);
    const r = await viaPage(ctx, "kk", send);
    expect(r).toMatchObject({ status: "sent", completed: true });
    expect(send).toHaveBeenCalledTimes(1);
    const sentPaths = (send.mock.calls[0] as unknown as [unknown, Array<{ path?: string }>])[1].map(
      (m) => m.path,
    );
    expect(sentPaths).toEqual([`${BOT}/kk.pdf`]);
    const db = (ctx as unknown as { db: ReturnType<typeof fakeDb> }).db;
    expect(db.tables.order_items![0]!.delivered_language).toBe("kk");
    expect(db.tables.orders![0]!.status).toBe("delivered");
  });

  it("без признака страницы и без Telegram — как нет заказа", async () => {
    const ctx = shop({}, null);
    const send = vi.fn(async () => "sent" as const);
    const r = await completeLanguageDelivery(ctx, { orderId: 7, itemId: "it1", lang: "ru" }, send);
    expect(r.status).toBe("not_found");
    expect(send).not.toHaveBeenCalled();
  });

  it("гонка: два выбора одновременно (два языка, двойной клик) — файл получает один", async () => {
    const ctx = shop({ platform: "instagram" }, null);
    const send = vi.fn(async () => "sent" as const);
    const [a, b] = await Promise.all([viaPage(ctx, "ru", send), viaPage(ctx, "kk", send)]);
    expect([a.status, b.status].sort()).toEqual(["already", "sent"]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
