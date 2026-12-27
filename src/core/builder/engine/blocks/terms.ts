import type { Lang } from "@/core/builder/spec";
import { SYSTEM } from "../i18n";
import { money } from "../money";
import { render } from "../template";
import type { Block, BlockContext, Inbound, OutButton, Row } from "../types";
import { CODE_ANSWER, readCode, type Code } from "./codes";

/**
 * Блок «pay.terms»: считает, сколько клиент платит. Ставится перед оплатой; сам денег не берёт.
 * Спрашивает только то, что включил владелец: доставку, адрес, код, чаевые.
 *
 * params:
 *   amount           сумма заказа: число или "{order.total}"
 *   currency         "KZT", ...; по умолчанию "KZT"
 *   discountPercent  скидка, %; discountFrom — с какой суммы
 *   delivery         [{text, price, freeFrom?, ask: "none"|"address"}] способы получить заказ
 *   promo            таблица промокодов (codes.ts)
 *   gifts            таблица сертификатов, которые выдаёт gift.issue
 *   tips             проценты чаевых, например [5, 10, 15]
 *   prepay           сколько процентов платить сейчас; остальное потом продавцу
 *   saveAs           переменная расчёта, по умолчанию "bill"
 *
 * Результат: bill = { sum, discount, delivery, delivery_name, address, tip, code, total, now, rest }.
 * Сумма к оплате сейчас — {bill.now}. Код занимает уже блок оплаты, вместе со счётом.
 */
const STATE = "_bill";

type Text = Partial<Record<Lang, string>>;
interface Way {
  text: Text;
  price: number;
  freeFrom?: number;
  ask?: "none" | "address";
}
type Phase = "way" | "address" | "code" | "tip";
interface State {
  at: Phase;
  way?: number;
  address?: string;
  code?: Code;
  tip?: number;
}
const PHASES: Phase[] = ["way", "address", "code", "tip"];

function params(ctx: BlockContext) {
  const p = ctx.params;
  const num = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);
  const raw = typeof p.amount === "string" ? Number(render(p.amount, ctx.conv.vars)) : p.amount;
  return {
    sum: typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0,
    currency: typeof p.currency === "string" ? p.currency.toUpperCase() : "KZT",
    percent: num(p.discountPercent),
    from: num(p.discountFrom),
    ways: Array.isArray(p.delivery) ? (p.delivery as Way[]) : [],
    promo: typeof p.promo === "string" ? p.promo : undefined,
    gifts: typeof p.gifts === "string" ? p.gifts : undefined,
    tips: Array.isArray(p.tips) ? (p.tips as number[]) : [],
    prepay: num(p.prepay),
    saveAs: typeof p.saveAs === "string" ? p.saveAs : "bill",
  };
}
type P = ReturnType<typeof params>;

/** До сотых у доллара, до целого у остальных: 1 234,5 тенге никто не переведёт. */
export const roundMoney = (n: number, currency: string) =>
  currency === "USD" ? Math.round(n * 100) / 100 : Math.round(n);

/** Весь расчёт в одном месте: порядок скидок всегда один и тот же. */
export function billOf(p: P, s: Omit<State, "at">) {
  const r = (n: number) => roundMoney(n, p.currency);
  const own = p.percent && p.sum >= p.from ? r((p.sum * p.percent) / 100) : 0;
  const rest = p.sum - own;
  const promo =
    s.code?.kind === "promo"
      ? Math.min(rest, r(s.code.percent ? (rest * s.code.percent) / 100 : (s.code.amount ?? 0)))
      : 0;
  const goods = r(rest - promo);
  const way = s.way === undefined ? undefined : p.ways[s.way];
  const free = way?.freeFrom && goods >= way.freeFrom;
  const delivery = way && !free ? r(way.price) : 0;
  const tip = r((goods * (s.tip ?? 0)) / 100);
  const full = r(goods + delivery + tip);
  const gift = s.code?.kind === "gift" ? Math.min(full, s.code.left ?? 0) : 0;
  const total = r(full - gift);
  const part = p.prepay && p.prepay < 100 ? r((total * p.prepay) / 100) : total;
  const now = part > 0 ? Math.min(part, total) : total;
  return { own, promo, delivery, tip, gift, total, now, rest: r(total - now), way };
}

function readState(ctx: BlockContext): State | null {
  try {
    const v: unknown = JSON.parse(String(ctx.conv.vars[STATE] ?? ""));
    return typeof v === "object" && v !== null ? (v as State) : null;
  } catch {
    return null;
  }
}

function say(ctx: BlockContext, text: string, buttons?: OutButton[], columns?: number) {
  ctx.effects.messages.push({
    chatId: ctx.conv.chatId,
    text,
    ...(buttons?.length ? { buttons } : {}),
    ...(columns ? { columns } : {}),
  });
}

function ask(ctx: BlockContext, p: P, s: State, why?: string): "wait" {
  ctx.conv.vars[STATE] = JSON.stringify(s);
  const head = why ? `${why}\n` : "";
  const skip = (): OutButton => ({ text: ctx.t(SYSTEM.skip), data: ctx.callback("skip") });
  if (s.at === "way") {
    const { own, promo } = billOf(p, s);
    say(
      ctx,
      head + ctx.t(SYSTEM.billWay),
      p.ways.map((w, i) => {
        const free = !w.price || (w.freeFrom && p.sum - own - promo >= w.freeFrom);
        const cost = free ? ctx.t(SYSTEM.billFree) : money(w.price, p.currency);
        return { text: `${ctx.t(w.text)}, ${cost}`, data: ctx.callback(`way:${i}`) };
      }),
    );
  } else if (s.at === "address") say(ctx, head + ctx.t(SYSTEM.billAddress));
  else if (s.at === "code") say(ctx, head + ctx.t(SYSTEM.billCode), [skip()]);
  else
    say(ctx, head + ctx.t(SYSTEM.billTip), [
      ...p.tips.map((n) => ({
        text: `${n}%`,
        data: ctx.callback(`tip:${n}`),
        join: n !== p.tips[0],
      })),
      { ...skip(), join: false },
    ]);
  return "wait";
}

/** Следующий вопрос, который включён и нужен; null — спрашивать больше нечего. */
function nextPhase(p: P, s: State, after: Phase | null): Phase | null {
  for (const phase of PHASES.slice(after ? PHASES.indexOf(after) + 1 : 0)) {
    if (phase === "way" && p.ways.length > 1) return phase;
    if (phase === "address" && s.way !== undefined && p.ways[s.way]?.ask === "address")
      return phase;
    if (phase === "code" && (p.promo || p.gifts)) return phase;
    if (phase === "tip" && p.tips.length) return phase;
  }
  return null;
}

function step(ctx: BlockContext, p: P, s: State, after: Phase | null): "wait" | "next" {
  const at = nextPhase(p, s, after);
  if (at) return ask(ctx, p, { ...s, at });
  delete ctx.conv.vars[STATE];
  const b = billOf(p, s);
  const order = orderOf(ctx);
  const way = b.way ? ctx.t(b.way.text) : "";
  const bill: Row = {
    id: `b${order ?? ""}${ctx.now.getTime()}`,
    sum: p.sum,
    discount: roundMoney(b.own + b.promo, p.currency),
    delivery: b.delivery,
    delivery_name: way,
    address: s.address ?? "",
    tip: b.tip,
    code: s.code?.code ?? "",
    code_kind: s.code?.kind ?? "",
    code_table: s.code?.table ?? "",
    code_limit: s.code?.limit ?? null,
    gift: b.gift,
    gift_left: s.code?.kind === "gift" ? roundMoney((s.code.left ?? 0) - b.gift, p.currency) : null,
    total: b.total,
    now: b.now,
    rest: b.rest,
    currency: p.currency,
    ...(order ? { order } : {}),
  };
  ctx.conv.vars[p.saveAs] = bill;
  if (order)
    for (const table of ctx.orderTables)
      ctx.effects.updates.push({
        table,
        id: order,
        set: {
          total: b.total,
          discount: bill.discount!,
          delivery: way,
          address: bill.address!,
          tip: b.tip,
          code: bill.code!,
        },
      });
  const m = (n: number) => money(n, p.currency);
  const lines: string[] = [
    ...(b.own + b.promo ? [`${ctx.t(SYSTEM.billDiscount)}: −${m(Number(bill.discount))}`] : []),
    ...(b.way ? [`${way}: ${b.delivery ? m(b.delivery) : ctx.t(SYSTEM.billFree)}`] : []),
    ...(b.tip ? [`${ctx.t(SYSTEM.billTips)}: ${m(b.tip)}`] : []),
    ...(b.gift ? [`${ctx.t(SYSTEM.billGift)}: −${m(b.gift)}`] : []),
  ];
  if (lines.length || b.rest)
    say(
      ctx,
      [
        `${ctx.t(SYSTEM.billSum)}: ${m(p.sum)}`,
        ...lines,
        `${ctx.t(SYSTEM.billTotal)}: ${m(b.total)}`,
        ...(b.rest
          ? [`${ctx.t(SYSTEM.billNow)}: ${m(b.now)}`, `${ctx.t(SYSTEM.billRest)}: ${m(b.rest)}`]
          : []),
      ].join("\n"),
    );
  return "next";
}

/** Заказ, сумма которого считается: {order.total} в amount. */
function orderOf(ctx: BlockContext): string | null {
  const name = /^\{([a-z][a-z0-9_]*)\./.exec(String(ctx.params.amount))?.[1];
  const v = name ? ctx.conv.vars[name] : null;
  return typeof v === "object" && v !== null && typeof v.id === "string" && "items" in v
    ? v.id
    : null;
}

export const payTerms: Block = {
  async run(ctx: BlockContext, input?: Inbound) {
    const p = params(ctx);
    if (!p.sum) {
      delete ctx.conv.vars[STATE];
      return "fail";
    }
    const s = readState(ctx);
    // Единственный способ получить заказ не спрашиваем.
    if (!input || !s)
      return step(ctx, p, { at: "way", ...(p.ways.length === 1 ? { way: 0 } : {}) }, null);
    const [cmd, arg] = input.kind === "callback" ? input.data.split(":").slice(2) : [];
    const text = input.kind === "text" ? input.text.trim() : "";
    if (s.at === "way") {
      const way = cmd === "way" ? Number(arg) : NaN;
      if (!p.ways[way]) return ask(ctx, p, s, ctx.t(SYSTEM.pressButton));
      return step(ctx, p, { ...s, way }, "way");
    }
    if (s.at === "address") {
      const at =
        input.kind === "location" ? `https://maps.google.com/?q=${input.lat},${input.lng}` : text;
      if (at.length < 3) return ask(ctx, p, s);
      return step(ctx, p, { ...s, address: at.slice(0, 300) }, "address");
    }
    if (s.at === "code") {
      if (cmd === "skip") return step(ctx, p, s, "code");
      if (!text) return ask(ctx, p, s);
      const code = await readCode(ctx, text, {
        currency: p.currency,
        today: ctx.today,
        ...(p.promo ? { promo: p.promo } : {}),
        ...(p.gifts ? { gifts: p.gifts } : {}),
      });
      if (typeof code === "string") return ask(ctx, p, s, ctx.t(CODE_ANSWER[code]));
      return step(ctx, p, { ...s, code }, "code");
    }
    if (cmd === "skip") return step(ctx, p, s, "tip");
    const tip = cmd === "tip" ? Number(arg) : Number(text.replace("%", "").trim() || NaN);
    if (!(cmd === "tip" ? p.tips.includes(tip) : tip >= 0 && tip <= 100))
      return ask(ctx, p, s, ctx.t(SYSTEM.pressButton));
    return step(ctx, p, { ...s, tip }, "tip");
  },
};
