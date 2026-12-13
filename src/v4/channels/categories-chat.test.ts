import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import {
  categoryLevel,
  deleteCategory,
  listCategories,
  saveCategory,
  setProductCategories,
} from "../core/categories";
import type { CheckoutShop } from "./checkout-card";
import { memoryOf } from "./shop-hook";
import { emptyMemory, shopTurn } from "./shop-turn";
import type { ShopTurnInput } from "./turn/memory";

/**
 * Разделы каталога в чате (153, вопрос 9). Telegram — кнопки разделов над
 * товарами без раздела; Direct — разделы номерами («2» открывает раздел), товары
 * без раздела — «Другие товары». Номер товара в разделе — его номер во всём
 * каталоге: «1, 3» оформляет те же товары, где бы покупатель ни был.
 */
const A = "eeeeeeee-0000-4000-8000-000000000153";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [],
  payMethods: [],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const ids: Record<string, string> = {};
const cats: Record<string, string> = {};

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  for (const [i, t] of ["Торт", "Эклер", "Свеча", "Открытка"].entries()) {
    ids[t] = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, created_at) values ($1, $2, 'file', 1000, now() + ($3 || ' s')::interval) returning id",
        [A, t, String(i)],
      )
    ).rows[0]!.id;
  }
  const save = async (name: string, parentId?: string) => {
    const r = await saveCategory(db(), { botId: A, name, parentId: parentId ?? null });
    if (!r.ok) throw new Error(r.code);
    return r.value;
  };
  cats.sweet = await save("Сладкое");
  cats.cakes = await save("Торты", cats.sweet);
  cats.empty = await save("Пусто");
  cats.decor = await save("Декор");
  for (const [p, c] of [
    ["Торт", [cats.cakes]],
    ["Эклер", [cats.sweet]],
    ["Свеча", [cats.decor]],
  ] as const)
    await setProductCategories(db(), { botId: A, productId: ids[p]!, ids: [...c] });
}, 60_000);
afterAll(async () => pg?.close());

type Turn = Awaited<ReturnType<typeof shopTurn>>;
const card = (r: Turn) => (r.delivery && "card" in r.delivery ? r.delivery.card : null);

function chat(channel: "telegram" | "instagram", chatId: string) {
  let memory = emptyMemory();
  return async (tap: ShopTurnInput["tap"]) => {
    const r = await shopTurn(db(), { botId: A, channel, chatId, shop, memory, tap });
    // Память — через сохранение и чтение, как между сообщениями.
    memory = memoryOf(JSON.parse(JSON.stringify(r.memory)));
    return r;
  };
}

describe("разделы каталога в чате (153)", () => {
  it("Telegram: разделы кнопками, пустой скрыт, товар без раздела остаётся наверху; вглубь и назад", async () => {
    const say = chat("telegram", "tg153");
    const root = card(await say({ kind: "start" }))!;
    // Порядок — порядок разделов (sort_order: кто создан раньше).
    expect(root.buttons.map((b) => b.label)).toEqual(["📁 Сладкое", "📁 Декор", "4. Открытка"]);
    const sweet = card(await say({ kind: "button", data: `cat:${cats.sweet}` }))!;
    expect(sweet.text.startsWith("Сладкое")).toBe(true);
    expect(sweet.buttons.map((b) => b.data)).toEqual([
      `cat:${cats.cakes}`,
      `open:${ids["Эклер"]}`,
      "cat:root",
    ]);
    // Номер товара — общий: эклер второй в каталоге.
    expect(sweet.buttons[1]!.label).toBe("2. Эклер");
    const cakes = card(await say({ kind: "button", data: `cat:${cats.cakes}` }))!;
    expect(cakes.buttons.map((b) => b.data)).toEqual([`open:${ids["Торт"]}`, `cat:${cats.sweet}`]);
    const up = card(await say({ kind: "button", data: "cat:root" }))!;
    expect(up.buttons[0]!.label).toBe("📁 Сладкое");
  });

  it("Direct: разделы номерами, «Другие товары», номер товара — общий для «1, 3»", async () => {
    const say = chat("instagram", "ig153");
    const root = card(await say({ kind: "start" }))!;
    expect(root.text).toContain("1. 📁 Сладкое");
    expect(root.text).toContain("2. 📁 Декор");
    expect(root.text).toContain("3. Другие товары");
    const sweet = card(await say({ kind: "text", text: "1" }))!;
    expect(sweet.text).toContain("1. 📁 Торты");
    expect(sweet.text).toContain("2. Другие товары");
    const rest = card(await say({ kind: "text", text: "2" }))!;
    expect(rest.text).toContain("2. Эклер");
    const offer = await say({ kind: "text", text: "1, 2" });
    const offerCard = card(offer)!;
    expect(offerCard.text).toContain("Торт");
    expect(offerCard.text).toContain("Эклер");
  });

  it("скрытый или удалённый раздел: товары не теряются, а память без раздела", async () => {
    await saveCategory(db(), { botId: A, id: cats.decor, name: "Декор", visible: false });
    const levels = categoryLevel(await listCategories(db(), A), Object.values(ids), null);
    expect(levels.products).toContain(ids["Свеча"]);
    await deleteCategory(db(), A, cats.sweet!);
    const row = await pg.query<{ category_ids: string[]; parent_id: string | null }>(
      "select p.category_ids, c.parent_id from v4.products p, v4.categories c where p.id = $1 and c.id = $2",
      [ids["Эклер"], cats.cakes],
    );
    expect(row.rows[0]).toEqual({ category_ids: [], parent_id: null });
    expect(memoryOf({ cat: { id: "not-a-uuid" } }).cat).toBeUndefined();
  });
});
