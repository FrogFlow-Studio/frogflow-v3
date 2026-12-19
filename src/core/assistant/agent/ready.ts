import type Anthropic from "@anthropic-ai/sdk";

/**
 * Готовые действия на частые просьбы магазина (шаг 2 развития, Яков 19.12):
 * «товар 001 — цена 700», «заказ 152 — передай трек» одним вызовом вместо
 * цепочки «найти → прочитать → изменить». Внутри — те же функции панели через
 * call_function (гвард, роль, журнал, «Да», откат), своего доступа к базе нет.
 */

export const PRODUCT_TOOL: Anthropic.Tool = {
  name: "product",
  description:
    "Найти товар по названию или номеру («001», «полотенце синее») и, если нужно, изменить его одним вызовом: цена (в обычных единицах валюты товара: 700 тг = 700), остаток, показ покупателям, название, описание, срок изготовления. Без changes — только показать товар. Несколько похожих — вернёт список, спроси, какой.",
  input_schema: {
    type: "object",
    properties: {
      find: { type: "string", description: "Название, его часть или номер товара" },
      changes: {
        type: "object",
        properties: {
          price: { type: "number" },
          currency: { type: "string" },
          stockQuantity: { type: ["integer", "null"] },
          isActive: { type: "boolean" },
          name: { type: "string" },
          description: { type: "string" },
          leadTimeDays: { type: ["integer", "null"] },
        },
      },
    },
    required: ["find"],
  },
};

export const ORDER_ACTIONS = ["confirm", "reject", "next", "prev", "remind"] as const;

export const ORDER_TOOL: Anthropic.Tool = {
  name: "order",
  description:
    "Заказ по номеру (номер заказа = его id): показать карточку и, если нужно, сразу сделать одно или несколько дел: action (confirm — подтвердить, reject — отклонить, next — следующий шаг, prev — вернуть шаг, remind — напомнить об оплате), tracking — трек-номер или ссылка покупателю, note — заметка к заказу, paid — оплата, принятая вручную (сумма в обычных единицах валюты; записывается после «Да» продавца).",
  input_schema: {
    type: "object",
    properties: {
      number: { type: "integer" },
      action: { type: "string", enum: [...ORDER_ACTIONS] },
      tracking: { type: "string" },
      note: { type: ["string", "null"] },
      paid: { type: "number" },
    },
    required: ["number"],
  },
};

export const READY_TOOLS = [PRODUCT_TOOL, ORDER_TOOL];

/** Функции панели, на которых стоят готовые действия: без них (другой каталог) действий нет. */
export const READY_NEEDS = [
  "productsFn",
  "editProductFn",
  "orderFn",
  "orderActionFn",
  "orderTrackingFn",
  "orderNoteFn",
  "recordPaymentFn",
];

const PRODUCT_CHANGE_KEYS = [
  "price",
  "currency",
  "stockQuantity",
  "isActive",
  "name",
  "description",
  "leadTimeDays",
] as const;

/** Только известные поля правки: лишнее модель не протащит в editProductFn. */
export function productChanges(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of PRODUCT_CHANGE_KEYS) if (k in src) out[k] = src[k];
  return Object.keys(out).length ? out : null;
}

export type ProductBrief = {
  id: string;
  name: string;
  price: unknown;
  currency: unknown;
  stock: unknown;
  active: unknown;
};

/** Строка товара из productsFn — коротко, чтобы не гонять модели весь список с категориями. */
export function productBrief(row: Record<string, unknown>): ProductBrief {
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    price: row.price ?? null,
    currency: row.currency ?? null,
    stock: row.stock_quantity ?? null,
    active: row.is_active ?? null,
  };
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Какой товар имел в виду человек: один найденный — он; среди нескольких —
 * точное совпадение названия или единственное, что начинается с запроса
 * («001» → «001 Полотенце»). Иначе — выбор за человеком.
 */
export function pickProduct(
  rows: ProductBrief[],
  find: string,
): { one: ProductBrief } | { many: ProductBrief[] } {
  if (rows.length === 1) return { one: rows[0]! };
  const q = norm(find);
  const exact = rows.filter((r) => norm(r.name) === q);
  if (exact.length === 1) return { one: exact[0]! };
  const starts = rows.filter((r) => norm(r.name).startsWith(q));
  if (starts.length === 1) return { one: starts[0]! };
  return { many: rows.slice(0, 10) };
}
