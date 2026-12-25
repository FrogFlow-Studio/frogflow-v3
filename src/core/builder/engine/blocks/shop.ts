import { SYSTEM } from "../i18n";
import { money } from "../money";
import type { Block, BlockContext, Inbound, OutButton, Row } from "../types";

/**
 * Блок «shop.cart»: каталог, карточка товара, корзина, оформление заказа.
 *
 * params:
 *   table        таблица товаров (по умолчанию "products"); поля name, price, description, photo
 *   ordersTable  куда записать заказ (по умолчанию "orders")
 *   currency     "KZT" | "KGS" | "UZS" | "RUB" | "USD", по умолчанию "KZT"
 *   saveAs       переменная заказа, по умолчанию "order"
 *
 * Результат: переменная order = { number, items, total, currency, status: "new" } и строка в ordersTable.
 * Цены при оформлении берутся из таблицы заново: изменившаяся цена или снятый товар не пройдут по старой.
 */

/** Товаров на одной странице каталога: у клавиатуры Telegram есть предел. */
const PAGE = 20;

interface Item {
  /** Номер строки товара в хранилище. */
  i: string;
  name: string;
  price: number;
  qty: number;
}

const T = {
  catalog: { ru: "Каталог", kk: "Каталог", uz: "Katalog", en: "Catalog", ky: "Каталог" },
  add: { ru: "В корзину", kk: "Себетке", uz: "Savatga", en: "Add to cart", ky: "Себетке" },
  added: {
    ru: "Добавлено в корзину",
    kk: "Себетке қосылды",
    uz: "Savatga qo'shildi",
    en: "Added to cart",
    ky: "Себетке кошулду",
  },
  cart: { ru: "🛒 Корзина", kk: "🛒 Себет", uz: "🛒 Savat", en: "🛒 Cart", ky: "🛒 Себет" },
  back: { ru: "← Каталог", kk: "← Каталог", uz: "← Katalog", en: "← Catalog", ky: "← Каталог" },
  empty: {
    ru: "Корзина пуста.",
    kk: "Себет бос.",
    uz: "Savat bo'sh.",
    en: "Your cart is empty.",
    ky: "Себет бош.",
  },
  total: { ru: "Итого", kk: "Барлығы", uz: "Jami", en: "Total", ky: "Жалпы" },
  checkout: {
    ru: "Оформить заказ",
    kk: "Тапсырыс беру",
    uz: "Buyurtma berish",
    en: "Checkout",
    ky: "Буйрутма берүү",
  },
  clear: { ru: "Очистить", kk: "Тазалау", uz: "Tozalash", en: "Clear", ky: "Тазалоо" },
  noProducts: {
    ru: "Товаров пока нет.",
    kk: "Әзірге тауар жоқ.",
    uz: "Hozircha mahsulot yo'q.",
    en: "No products yet.",
    ky: "Азырынча товар жок.",
  },
  changed: {
    ru: "Цены или наличие изменились, проверьте корзину.",
    kk: "Баға немесе қолда бар тауар өзгерді, себетті тексеріңіз.",
    uz: "Narx yoki mavjudlik o'zgardi, savatni tekshiring.",
    en: "Prices or availability changed, please check your cart.",
    ky: "Баа же бар товар өзгөрдү, себетти текшериңиз.",
  },
  useButtons: {
    ru: "Пожалуйста, выберите вариант кнопкой.",
    kk: "Батырма арқылы таңдаңыз.",
    uz: "Iltimos, tugma orqali tanlang.",
    en: "Please use the buttons.",
    ky: "Баскыч аркылуу тандаңыз.",
  },
};

function params(ctx: BlockContext) {
  const p = ctx.params;
  const str = (v: unknown, d: string) => (typeof v === "string" && v ? v : d);
  return {
    table: str(p.table, "products"),
    ordersTable: str(p.ordersTable, "orders"),
    currency: str(p.currency, "KZT"),
    saveAs: str(p.saveAs, "order"),
  };
}

function priceOf(row: Row): number | null {
  const v = row.price;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

function readCart(ctx: BlockContext): Item[] {
  const raw = ctx.conv.vars._cart;
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw) as Item[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCart(ctx: BlockContext, items: Item[]) {
  if (items.length) ctx.conv.vars._cart = JSON.stringify(items);
  else delete ctx.conv.vars._cart;
}

const count = (items: Item[]) => items.reduce((n, it) => n + it.qty, 0);

function say(ctx: BlockContext, text: string, buttons?: OutButton[], photo?: string) {
  ctx.effects.messages.push({
    chatId: ctx.conv.chatId,
    text,
    ...(buttons?.length ? { buttons } : {}),
    ...(photo ? { media: { kind: "photo" as const, url: photo } } : {}),
  });
}

async function showCatalog(
  ctx: BlockContext,
  p: ReturnType<typeof params>,
  prefix?: string,
  offset = 0,
) {
  const found = await ctx.store.listRecords(p.table, { offset, limit: PAGE + 1 });
  const more = found.length > PAGE;
  const items = found
    .slice(0, PAGE)
    .map(({ id, row }) => ({ r: row, i: id, price: priceOf(row) }))
    .filter((x) => x.price !== null && x.r.name);
  if (!items.length && !more) {
    say(ctx, ctx.t(T.noProducts));
    return "fail" as const;
  }
  const n = count(readCart(ctx));
  say(ctx, (prefix ? prefix + "\n" : "") + ctx.t(T.catalog), [
    ...items.map((x) => ({
      text: `${x.r.name} · ${money(x.price!, p.currency)}`,
      data: ctx.callback(`p:${x.i}`),
    })),
    ...(more ? [{ text: ctx.t(SYSTEM.more), data: ctx.callback(`l:${offset + PAGE}`) }] : []),
    ...(n ? [{ text: `${ctx.t(T.cart)} (${n})`, data: ctx.callback("c") }] : []),
  ]);
  return "wait" as const;
}

async function showProduct(ctx: BlockContext, p: ReturnType<typeof params>, i: string) {
  const row = await ctx.store.getRecord(p.table, i);
  const price = row ? priceOf(row) : null;
  if (!row || price === null) return showCatalog(ctx, p);
  const desc = typeof row.description === "string" && row.description ? `\n${row.description}` : "";
  const photo =
    typeof row.photo === "string" && /^https:\/\//.test(row.photo) ? row.photo : undefined;
  say(
    ctx,
    `${row.name}\n${money(price, p.currency)}${desc}`,
    [
      { text: ctx.t(T.add), data: ctx.callback(`a:${i}`) },
      { text: ctx.t(T.back), data: ctx.callback("l") },
    ],
    photo,
  );
  return "wait" as const;
}

function showCart(ctx: BlockContext, p: ReturnType<typeof params>, prefix?: string) {
  const items = readCart(ctx);
  if (!items.length) return showCatalogSync(ctx, p, ctx.t(T.empty));
  const lines = items.map(
    (it) => `${it.name} × ${it.qty} = ${money(it.price * it.qty, p.currency)}`,
  );
  const total = items.reduce((s, it) => s + it.price * it.qty, 0);
  say(
    ctx,
    [...(prefix ? [prefix] : []), ...lines, `${ctx.t(T.total)}: ${money(total, p.currency)}`].join(
      "\n",
    ),
    [
      { text: ctx.t(T.checkout), data: ctx.callback("o"), style: "success" },
      { text: ctx.t(T.clear), data: ctx.callback("x") },
      { text: ctx.t(T.back), data: ctx.callback("l") },
    ],
  );
  return Promise.resolve("wait" as const);
}

const showCatalogSync = (ctx: BlockContext, p: ReturnType<typeof params>, prefix?: string) =>
  showCatalog(ctx, p, prefix);

async function checkout(ctx: BlockContext, p: ReturnType<typeof params>) {
  const items = readCart(ctx);
  if (!items.length) return showCatalog(ctx, p, ctx.t(T.empty));
  // Пересчёт по актуальной таблице: цена могла измениться, товар могли снять.
  const fresh: Item[] = [];
  let changed = false;
  for (const it of items) {
    const row = await ctx.store.getRecord(p.table, it.i);
    const price = row ? priceOf(row) : null;
    if (!row || row.name !== it.name || price === null) {
      changed = true;
      continue;
    }
    if (price !== it.price) changed = true;
    fresh.push({ ...it, price });
  }
  if (changed) {
    writeCart(ctx, fresh);
    return showCart(ctx, p, ctx.t(T.changed));
  }
  const number = await ctx.store.nextSeq("order");
  const total = fresh.reduce((s, it) => s + it.price * it.qty, 0);
  const itemsText = fresh.map((it) => `${it.name} × ${it.qty}`).join(", ");
  const order: Row = { number, items: itemsText, total, currency: p.currency, status: "new" };
  ctx.conv.vars[p.saveAs] = order;
  ctx.effects.rows.push({
    table: p.ordersTable,
    row: { ...order, items_json: JSON.stringify(fresh), chat_id: ctx.conv.chatId },
  });
  writeCart(ctx, []);
  return "next" as const;
}

export const shopCart: Block = {
  async run(ctx: BlockContext, input?: Inbound) {
    const p = params(ctx);
    if (!input) return showCatalog(ctx, p);
    if (input.kind !== "callback") {
      say(ctx, ctx.t(T.useButtons));
      return "wait";
    }
    const [cmd, arg] = input.data.split(":").slice(2);
    // Номер строки или страницы: только цифры, нажатие могло быть подделано.
    const i = /^\d{1,15}$/.test(arg ?? "") ? arg! : "";
    if (cmd === "l") return showCatalog(ctx, p, undefined, Number(i));
    if (cmd === "c") return showCart(ctx, p);
    if (cmd === "x") {
      writeCart(ctx, []);
      return showCatalog(ctx, p);
    }
    if (cmd === "o") return checkout(ctx, p);
    if (cmd === "p" && i) return showProduct(ctx, p, i);
    if (cmd === "a" && i) {
      const row = await ctx.store.getRecord(p.table, i);
      const price = row ? priceOf(row) : null;
      if (!row || price === null) return showCatalog(ctx, p);
      const items = readCart(ctx);
      const existing = items.find((it) => it.i === i && it.name === row.name);
      if (existing) existing.qty = Math.min(existing.qty + 1, 99);
      else items.push({ i, name: String(row.name), price, qty: 1 });
      writeCart(ctx, items);
      return showCatalog(ctx, p, ctx.t(T.added));
    }
    return "wait";
  },
};
