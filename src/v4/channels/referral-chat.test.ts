import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordPayment } from "../core/money/money";
import { saveProduct } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";
import type { ShopReferral } from "./shop-turn";

/**
 * «Пригласи друга» в v4 (095), как в v3 (core/referrals): новый покупатель по
 * ссылке ref_<id> получает промокод на первый заказ, пригласивший — промокод и
 * сообщение, когда друг получил первую покупку, один раз. Своя ссылка — по слову.
 */
const A = "acacacac-0000-4000-8000-00000000c095";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: [],
  minDate: "2026-12-10",
};
const referral: ShopReferral = { botUsername: "@shop_bot", percent: async () => 15 };

let pg: PGlite;
// Номера событий общие на файл: один chatId в двух тестах не должен считаться повтором.
let events = 0;
let productId = "";
let secondId = "";
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const saved = await saveProduct(db(), {
    botId: A,
    title: "Гайд",
    kind: "file",
    priceMinor: 500_000,
  });
  if (!saved.ok) throw new Error(saved.code);
  productId = saved.value;
  const second = await saveProduct(db(), {
    botId: A,
    title: "Курс",
    kind: "file",
    priceMinor: 300_000,
  });
  if (!second.ok) throw new Error(second.code);
  secondId = second.value;
}, 60_000);
afterAll(async () => pg.close());

function chat(
  chatId: string,
  over: Partial<CheckoutShop> = {},
  ref: ShopReferral | null = referral,
) {
  const calls: { text: string; buttons: { label: string; data: string }[] }[] = [];
  const send = async (m: { text: string; buttons: { label: string; data: string }[] }) => {
    calls.push({ text: m.text, buttons: m.buttons });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  const tap = (t: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
    runShopHook(db(), {
      botId: A,
      shop: { ...shop, ...over },
      send,
      ...(ref ? { referral: ref } : {}),
      event: {
        eventId: `${chatId}-${++events}`,
        channel: "telegram",
        chatId,
        windowOpen: true,
        tap: t,
      },
    });
  return { calls, tap, last: () => calls.at(-1)! };
}

async function orderOf(chatId: string): Promise<{ id: string; total: number }> {
  const r = await pg.query<{ id: string; total: number }>(
    `select o.id, o.total_minor::int total from v4.orders o
     join v4.buyer_channels bc on bc.buyer_id = o.buyer_id and bc.bot_id = o.bot_id
     where bc.external_id = $1 order by o.created_at desc limit 1`,
    [chatId],
  );
  return r.rows[0]!;
}

async function buy(c: ReturnType<typeof chat>, id = productId) {
  await c.tap({ kind: "button", data: `open:${id}` });
  const offer = c.last().buttons.find((b) => b.data.startsWith("offer:"));
  await c.tap({ kind: "button", data: offer!.data });
  for (let i = 0; i < 5 && !/^№\d/.test(c.last().text); i++) {
    const next = c.last().buttons.find((b) => b.data !== "back" && b.data !== "human");
    if (!next) break;
    await c.tap({ kind: "button", data: next.data });
  }
  expect(c.last().text).toMatch(/^№\d/);
}

const rewards = async () =>
  (
    await pg.query<{ params: { code: string; percent: number } }>(
      "select params from v4.notifications where bot_id = $1 and kind = 'referral_reward'",
      [A],
    )
  ).rows;

describe("пригласи друга (095)", () => {
  it("друг по ссылке — промокод сразу; первая выданная покупка — награда пригласившему один раз", async () => {
    const host = chat("1001");
    await host.tap({ kind: "start", payload: "" });

    const friend = chat("2002");
    await friend.tap({ kind: "start", payload: "ref_1001" });
    expect(friend.last().text).toMatch(/Ваш промокод WELCOME-[0-9A-F]{6} — скидка 15%/);
    const welcome = /WELCOME-[0-9A-F]{6}/.exec(friend.last().text)![0];
    const promo = await pg.query<{ max_uses: number; value: number }>(
      "select max_uses, value::int from v4.promo_codes where bot_id = $1 and code = $2",
      [A, welcome],
    );
    expect(promo.rows[0]).toEqual({ max_uses: 1, value: 15 });

    // Повтор ссылки — обычный /start, второго кода нет.
    await friend.tap({ kind: "start", payload: "ref_1001" });
    expect(friend.last().text).not.toContain("промокод WELCOME");

    await buy(friend);
    expect(await rewards()).toEqual([]);
    const o = await orderOf("2002");
    const paid = await recordPayment(db(), {
      botId: A,
      orderId: o.id,
      amountMinor: o.total,
      currency: "KZT",
      method: "transfer",
      externalRef: "ref-pay-1",
      by: "t",
    });
    expect(paid.ok).toBe(true);
    const got = await rewards();
    expect(got).toHaveLength(1);
    expect(got[0]!.params.code).toMatch(/^REF-[0-9A-F]{6}$/);
    expect(got[0]!.params.percent).toBe(15);
    const to = await pg.query<{ ext: string }>(
      `select bc.external_id ext from v4.notifications n
       join v4.buyer_channels bc on bc.buyer_id = (n.params->>'buyer_id')::uuid
       where n.bot_id = $1 and n.kind = 'referral_reward'`,
      [A],
    );
    expect(to.rows.map((r) => r.ext)).toEqual(["1001"]);

    // Вторая покупка друга награды не даёт.
    await buy(friend, secondId);
    const o2 = await orderOf("2002");
    await recordPayment(db(), {
      botId: A,
      orderId: o2.id,
      amountMinor: o2.total,
      currency: "KZT",
      method: "transfer",
      externalRef: "ref-pay-2",
      by: "t",
    });
    expect(await rewards()).toHaveLength(1);
  });

  it("давний покупатель «другом» не становится; себя не пригласить; без модуля — обычный старт", async () => {
    const old = chat("3003");
    await buy(old);
    await old.tap({ kind: "start", payload: "ref_1001" });
    expect(old.last().text).not.toContain("WELCOME");
    const self = chat("1001");
    await self.tap({ kind: "start", payload: "ref_1001" });
    expect(self.last().text).not.toContain("WELCOME");
    const off = chat("4004", { modules: { referral: false } });
    await off.tap({ kind: "start", payload: "ref_1001" });
    expect(off.calls.some((m) => m.text.includes("WELCOME"))).toBe(false);
    const n = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.referrals where bot_id = $1",
      [A],
    );
    expect(n.rows[0]!.n).toBe(1);
  });

  it("«пригласить друга» — своя ссылка и сводка; без имени бота — слово идёт дальше", async () => {
    const host = chat("1001");
    await host.tap({ kind: "text", text: "Как пригласить друга?" });
    expect(host.last().text).toContain("https://t.me/shop_bot?start=ref_1001");
    expect(host.last().text).toContain("скидку 15%");
    expect(host.last().text).toContain("По ссылке пришло: 1, купили: 1.");
    const nameless = chat("1001", {}, { percent: async () => 15 });
    const before = nameless.calls.length;
    await nameless.tap({ kind: "text", text: "реферальная ссылка" });
    expect(nameless.calls.slice(before).some((m) => m.text.includes("t.me/"))).toBe(false);
  });

  it("роль магазина не удаляет приглашения и подарочные коды (решение 2)", async () => {
    await expect(
      pg.transaction(async (tx) => {
        await tx.query("set local role tenant_bot");
        await tx.query("delete from v4.referrals where bot_id = $1", [A]);
      }),
    ).rejects.toThrow(/permission denied/);
  });
});
