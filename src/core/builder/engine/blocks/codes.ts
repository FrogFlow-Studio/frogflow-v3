import { SYSTEM } from "../i18n";
import { dropOrder } from "./orders";
import type { BlockContext, Row, StoredRow } from "../types";

/**
 * Промокоды и сертификаты. Промокод — строка таблицы владельца: code, percent или amount, limit
 * (сколько раз всего), until. Сертификат — строка, которую выписал бот: code, left, currency.
 *
 * Код занимается, когда выставлен счёт, и держится за этим счётом: два клиента не потратят
 * последний промокод или один сертификат. Отменённый счёт код освобождает.
 */
const PROMO = "promo:";
const GIFT = "gift:";
/** Какие коды держат неоплаченные счета клиента: код → номер счёта и занятые ключи. */
export const CODES = "_codes";

export interface Code {
  code: string;
  kind: "promo" | "gift";
  table: string;
  percent?: number;
  amount?: number;
  /** Предел промокода или остаток сертификата. */
  limit?: number;
  left?: number;
}

export type Held = Record<string, { inv: string; keys: string[] }>;
type Ctx = Pick<BlockContext, "conv" | "store" | "effects" | "now" | "orderTables">;

export const normalCode = (raw: string) => raw.trim().toUpperCase().replace(/\s+/g, "");

export function heldCodes(vars: BlockContext["conv"]["vars"]): Held {
  try {
    const v: unknown = JSON.parse(String(vars[CODES] ?? "{}"));
    return typeof v === "object" && v !== null ? (v as Held) : {};
  } catch {
    return {};
  }
}

export function writeCodes(vars: BlockContext["conv"]["vars"], held: Held) {
  if (Object.keys(held).length) vars[CODES] = JSON.stringify(held);
  else delete vars[CODES];
}

const positive = (v: unknown) => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

async function findCode(ctx: Ctx, table: string, code: string): Promise<Row | null> {
  for (let offset = 0; ; offset += 200) {
    const page: StoredRow[] = await ctx.store.listRecords(table, { offset, limit: 200 });
    const hit = page.find((r) => normalCode(String(r.row.code ?? "")) === code);
    if (hit) return hit.row;
    if (page.length < 200) return null;
  }
}

const over = (row: Row, today: string) =>
  typeof row.until === "string" && row.until !== "" && row.until.slice(0, 10) < today;

/** Что даёт код этому клиенту. Строкой — почему не подошёл. */
export async function readCode(
  ctx: Ctx,
  raw: string,
  from: { promo?: string; gifts?: string; currency: string; today: string },
): Promise<Code | "unknown" | "over" | "used" | "busy"> {
  const code = normalCode(raw);
  if (!/^[\p{L}\p{N}_-]{2,40}$/u.test(code)) return "unknown";
  const mine = Object.hasOwn(heldCodes(ctx.conv.vars), code);
  const gift = from.gifts ? await findCode(ctx, from.gifts, code) : null;
  if (gift && from.gifts) {
    const left = positive(gift.left);
    if (!left) return "used";
    if (gift.status === "cancelled" || String(gift.currency ?? from.currency) !== from.currency)
      return "unknown";
    if (over(gift, from.today)) return "over";
    if (!mine && (await ctx.store.claimedKeys(`${GIFT}${code}`)).has(`${GIFT}${code}`))
      return "busy";
    return { code, kind: "gift", table: from.gifts, left };
  }
  const promo = from.promo ? await findCode(ctx, from.promo, code) : null;
  if (!promo || !from.promo) return "unknown";
  if (over(promo, from.today)) return "over";
  const percent = Math.min(positive(promo.percent) ?? 0, 100) || undefined;
  const amount = positive(promo.amount);
  if (!percent && !amount) return "unknown";
  const limit = positive(promo.limit);
  if (!mine) {
    const taken = await ctx.store.claimedKeys(`${PROMO}${code}:`);
    if (taken.has(`${PROMO}${code}:u:${ctx.conv.chatId}`)) return "used";
    const spent = [...taken].filter((k) => k.startsWith(`${PROMO}${code}:n:`)).length;
    if (limit && spent >= limit) return "over";
  }
  return {
    code,
    kind: "promo",
    table: from.promo,
    ...(percent ? { percent } : { amount: amount! }),
    ...(limit ? { limit: Math.floor(limit) } : {}),
  };
}

/** Закрепляет код за счётом. false — код успели потратить; занятое возвращается. */
export async function holdCode(
  ctx: Ctx,
  code: { code: string; kind: string; limit?: number },
  invoice: string,
  order?: string,
): Promise<boolean> {
  const held = heldCodes(ctx.conv.vars);
  const before = Object.hasOwn(held, code.code) ? held[code.code] : undefined;
  if (before) {
    // По прошлому счёту клиент уже сообщил о переводе: деньги могли уйти, код там и остаётся.
    const old = (await ctx.store.findRows("invoices", before.inv))[0];
    if (old?.status === "reported") return false;
    // Прошлый счёт с этим кодом клиент не оплатил: код переходит к новому, прежний закрыт.
    held[code.code] = { ...before, inv: invoice };
    writeCodes(ctx.conv.vars, held);
    dropInvoice(ctx, before.inv);
    // Прошлый заказ с этим кодом брошен: его товар держать больше не для кого.
    if (typeof old?.order_id === "string" && old.order_id !== order)
      await dropOrder(ctx, old.order_id);
    return true;
  }
  const got: string[] = [];
  // «mine» здесь значит, что клиент уже потратил этот код раньше.
  const take = async (key: string) => {
    if ((await ctx.store.claim(key, ctx.conv.chatId)) !== "claimed") return false;
    got.push(key);
    ctx.effects.claimed.push(key);
    return true;
  };
  let ok = false;
  if (code.kind === "gift") ok = await take(`${GIFT}${code.code}`);
  else if (await take(`${PROMO}${code.code}:u:${ctx.conv.chatId}`)) {
    ok = !code.limit;
    for (let n = 1; !ok && n <= (code.limit ?? 0); n++)
      ok = await take(`${PROMO}${code.code}:n:${n}`);
  }
  if (!ok) {
    for (const key of got) await ctx.store.release(key, ctx.conv.chatId);
    ctx.effects.claimed = ctx.effects.claimed.filter((k) => !got.includes(k));
    return false;
  }
  held[code.code] = { inv: invoice, keys: got };
  writeCodes(ctx.conv.vars, held);
  return true;
}

/** Закрыть неоплаченный счёт: оплатить его уже нельзя, напоминать о нём незачем. */
export function dropInvoice(ctx: Pick<Ctx, "conv" | "effects">, id: string) {
  ctx.effects.updates.push({ table: "invoices", id, set: { status: "expired" } });
  stopChasing(ctx, id);
}

export const unpaidKey = (chatId: string, what: "remind" | "over", id: string) =>
  `${chatId}:unpaid-${what}:${id}`;

/** Счёт оплачен или закрыт: напоминание и отмена по сроку больше не нужны. */
export function stopChasing(ctx: Pick<Ctx, "conv" | "effects">, id: string) {
  for (const what of ["remind", "over"] as const)
    ctx.effects.jobs.push({ op: "cancel", key: unpaidKey(ctx.conv.chatId, what, id) });
}

/** Счёт оплачен: код потрачен. Ключ сертификата с остатком освобождаем. */
export function spendCodes(
  ctx: Pick<Ctx, "conv" | "effects">,
  invoice: string,
  keepsLeft: boolean,
) {
  const held = heldCodes(ctx.conv.vars);
  for (const [code, h] of Object.entries(held)) {
    if (h.inv !== invoice) continue;
    if (keepsLeft) ctx.effects.free.push(...h.keys.filter((k) => k.startsWith(GIFT)));
    delete held[code];
  }
  writeCodes(ctx.conv.vars, held);
}

/** Счёт отменён: код снова можно ввести. */
export function freeCodes(ctx: Pick<Ctx, "conv" | "effects">, invoice: string) {
  const held = heldCodes(ctx.conv.vars);
  for (const [code, h] of Object.entries(held)) {
    if (h.inv !== invoice) continue;
    ctx.effects.free.push(...h.keys);
    delete held[code];
  }
  writeCodes(ctx.conv.vars, held);
}

export const CODE_ANSWER = {
  unknown: SYSTEM.codeUnknown,
  over: SYSTEM.codeOver,
  used: SYSTEM.codeUsed,
  busy: SYSTEM.codeBusy,
} as const;
