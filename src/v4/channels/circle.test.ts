import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import { todayInTz } from "@/core/fulfillment/pure";
import type { Tenant } from "@/core/tenant/types";
import { pgliteV4, v4Db } from "../test/pg";
import { productCircle, rememberCircle, setProductCircle } from "../seller/media-rates";
import { sendTelegramCircle } from "./senders.server";
import { buttonShop, runShopHook, v4ShopFacts, type CardPost, type ShopEvent } from "./shop-hook";

/**
 * Карточка товара с видео-кружком (139, этап 10.8): в Telegram под карточкой
 * приходит кружок, один раз на показ товара; в Instagram кружка нет. Telegram
 * не берёт кружок ссылкой — первый раз файл, потом запомненный file_id.
 */
const A = "a1a1a1a1-0000-4000-8000-000000000139";
let pg: PGlite;
let product = "";
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold')`,
    [A],
  );
  product = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Курс', 'file', 1000000) returning id",
      [A],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg?.close());

async function chat(channel: ShopEvent["channel"], chatId: string) {
  const facts = await v4ShopFacts(db(), A);
  const shop = buttonShop({ vertical: "courses" } as unknown as Pick<Tenant, "vertical">, facts, {
    pickup: false,
    delivery: false,
    zones: [],
    dates: [],
    today: todayInTz("Asia/Almaty"),
  });
  const seen: CardPost[] = [];
  let n = 0;
  const press = (data: string) =>
    runShopHook(db(), {
      botId: A,
      shop,
      send: async (m: CardPost) => {
        seen.push(m);
        return { outcome: "sent" as const, messageId: `m${seen.length}` };
      },
      event: {
        eventId: `${chatId}-${++n}`,
        channel,
        chatId,
        windowOpen: true,
        tap: { kind: "button", data },
      },
    });
  return { seen, press };
}

describe("кружок товара", () => {
  it("путь только свой; смена пути сбрасывает file_id", async () => {
    expect(
      await setProductCircle(db(), { botId: A, productId: product, path: "other/x.mp4" }),
    ).toEqual({ ok: false, code: "bad_status" });
    const path = `${A}/circle/1.mp4`;
    expect(await setProductCircle(db(), { botId: A, productId: product, path })).toEqual({
      ok: true,
      value: true,
    });
    expect(await rememberCircle(db(), { botId: A, productId: product, path, fileId: "F1" })).toBe(
      true,
    );
    // Чужой путь (кружок сменили, пока шла загрузка) file_id не пишет.
    expect(
      await rememberCircle(db(), { botId: A, productId: product, path: "old", fileId: "F0" }),
    ).toBe(false);
    expect(await productCircle(db(), A, product)).toEqual({ path, fileId: "F1" });
    await setProductCircle(db(), { botId: A, productId: product, path });
    expect((await productCircle(db(), A, product))?.fileId).toBe("F1");
    await setProductCircle(db(), { botId: A, productId: product, path: `${A}/circle/2.mp4` });
    expect(await productCircle(db(), A, product)).toEqual({
      path: `${A}/circle/2.mp4`,
      fileId: null,
    });
  });

  it("Telegram: кружок у карточки при первом открытии товара, повтор без него; Instagram — нет", async () => {
    const tg = await chat("telegram", "tg-1");
    await tg.press(`open:${product}`);
    const first = tg.seen.at(-1)!;
    expect(first.videoNote).toEqual({
      productId: product,
      path: `${A}/circle/2.mp4`,
      fileId: null,
    });
    await tg.press(`open:${product}`);
    expect(tg.seen.at(-1)!.videoNote).toBeUndefined();

    const ig = await chat("instagram", "ig-1");
    await ig.press(`open:${product}`);
    expect(ig.seen.at(-1)!.videoNote).toBeUndefined();
  });

  it("отправка: нет file_id — загрузка файла и запомнить; file_id есть — без загрузки", async () => {
    const calls: string[] = [];
    let remembered = "";
    const api: TelegramApi = {
      call: async <T>(method: string) => {
        calls.push(method);
        return { ok: true } as TgResult<T>;
      },
      fileUrl: (f) => f,
      upload: async (method, fields, file) => {
        calls.push(`upload:${method}:${file.field}:${String(fields.chat_id)}`);
        return { ok: true, result: { video_note: { file_id: "NEW" } } };
      },
    };
    const deps = {
      download: async () => new Blob(["mp4"]),
      remember: async (id: string) => {
        remembered = id;
      },
    };
    expect(await sendTelegramCircle(api, "7", { path: "p", fileId: null }, deps)).toBe("sent");
    expect(calls).toEqual(["upload:sendVideoNote:video_note:7"]);
    expect(remembered).toBe("NEW");

    calls.length = 0;
    expect(await sendTelegramCircle(api, "7", { path: "p", fileId: "NEW" }, deps)).toBe("sent");
    expect(calls).toEqual(["sendVideoNote"]);
  });

  it("устаревший file_id Telegram отверг — загружаем файл; обрыв — не повторяем", async () => {
    const calls: string[] = [];
    const api: TelegramApi = {
      call: async <T>(method: string) => {
        calls.push(method);
        return { ok: false, error_code: 400, description: "wrong file identifier" } as TgResult<T>;
      },
      fileUrl: (f) => f,
      upload: async () => {
        calls.push("upload");
        return { ok: false, description: "timeout" };
      },
    };
    const deps = { download: async () => new Blob(["mp4"]), remember: async () => undefined };
    expect(await sendTelegramCircle(api, "7", { path: "p", fileId: "OLD" }, deps)).toBe("unknown");
    expect(calls).toEqual(["sendVideoNote", "upload"]);
  });
});
