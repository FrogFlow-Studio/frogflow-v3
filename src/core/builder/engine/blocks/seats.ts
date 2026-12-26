import type { Lang } from "@/core/builder/spec";
import { render } from "../template";
import type { Block, BlockContext, Effects, Row } from "../types";

/**
 * Места в зале: схема открывается приложением внутри чата, гость отмечает места, бот держит их
 * за ним до оплаты. Место занимается атомарно (ключ seat:<событие>:<место>), поэтому последнее
 * место достаётся одному из двух, кто выбрал его одновременно.
 *
 * «seats.pick» — выбор. params:
 *   table        таблица мест владельца, по умолчанию seats
 *   label        поле с названием места, по умолчанию seat
 *   price        поле с ценой места (необязательно): итог в {seats.total}
 *   group        поле ряда или зоны для схемы (необязательно)
 *   event        к какому событию места, шаблон, например "{event.name}"
 *   max          сколько мест за раз, по умолчанию 4
 *   general      true — без схемы: гость выбирает только число мест, бот берёт свободные
 *   holdMinutes  сколько места держатся до оплаты, по умолчанию 60 (перевод проверяют не сразу)
 *   onExpire     шаг с блоком seats.release: снимет бронь, если оплаты не было
 *   text, button {ru,...} подпись и кнопка, которая открывает схему
 * Итог в seats: list (через запятую), count, total.
 *
 * «seats.confirm» — в цепочке payments.onPaid, до билета: места за гостем навсегда. Если бронь
 * успела сняться и место взял другой, продавец получает записку, шаг уходит в onFail.
 * «seats.release» — шаг onExpire блока seats.pick: снимает неоплаченную бронь.
 */
type Text = Partial<Record<Lang, string>>;

const TEXT: Record<"pick" | "button" | "taken" | "soldOut" | "badPick" | "released", Text> = {
  pick: {
    ru: "Выберите места на схеме.",
    kk: "Сызбадан орын таңдаңыз.",
    uz: "Sxemadan joy tanlang.",
    en: "Choose your seats on the map.",
    ky: "Схемадан орун тандаңыз.",
  },
  button: {
    ru: "🎟 Выбрать места",
    kk: "🎟 Орын таңдау",
    uz: "🎟 Joy tanlash",
    en: "🎟 Choose seats",
    ky: "🎟 Орун тандоо",
  },
  taken: {
    ru: "Эти места только что заняли: {0}. Выберите другие.",
    kk: "Бұл орындарды жаңа ғана алып қойды: {0}. Басқасын таңдаңыз.",
    uz: "Bu joylarni hozirgina band qilishdi: {0}. Boshqasini tanlang.",
    en: "These seats were just taken: {0}. Please choose others.",
    ky: "Бул орундарды азыр эле ээлеп алышты: {0}. Башкасын тандаңыз.",
  },
  soldOut: {
    ru: "Свободных мест меньше, чем вы выбрали. Выберите меньше.",
    kk: "Бос орын сіз таңдағаннан аз. Азырақ таңдаңыз.",
    uz: "Bo'sh joylar siz tanlagandan kam. Kamroq tanlang.",
    en: "There are fewer free seats than you chose. Please choose fewer.",
    ky: "Бош орун сиз тандагандан аз. Азыраак тандаңыз.",
  },
  badPick: {
    ru: "Не получилось прочитать выбор. Откройте схему ещё раз.",
    kk: "Таңдауды оқу мүмкін болмады. Сызбаны қайта ашыңыз.",
    uz: "Tanlovni o'qib bo'lmadi. Sxemani qayta oching.",
    en: "Could not read your choice. Please open the map again.",
    ky: "Тандоону окуу мүмкүн болбоду. Схеманы кайра ачыңыз.",
  },
  released: {
    ru: "Бронь мест снята: оплаты не было. Места можно выбрать заново.",
    kk: "Орын брондауы алынды: төлем болмады. Орындарды қайта таңдауға болады.",
    uz: "Joylar broni bekor qilindi: to'lov bo'lmadi. Joylarni qayta tanlash mumkin.",
    en: "Your seat hold was released: no payment came. You can choose seats again.",
    ky: "Орун брону алынды: төлөм болгон жок. Орундарды кайра тандаса болот.",
  },
};

const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((s) => typeof s === "string");
const str = (v: unknown, d: string) => (typeof v === "string" && v ? v : d);

/** Событие в ключе места: без двоеточий и длинных хвостов. */
export const seatNs = (event: string) =>
  event
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .slice(0, 60) || "all";
export const seatKey = (ns: string, label: string) => `seat:${ns}:${label}`;

const HOLD = "_hold";
const PICKED = "_picked";

/**
 * Бронь гостя. pick — выбрал и ещё не заплатил, pay — перевод проверяет продавец, sold — места
 * его. Заменить новым выбором можно только pick: остальное уже чужие деньги.
 */
export interface Hold {
  ns: string;
  seats: string[];
  state: "pick" | "pay" | "sold";
  /** Шаг, который снимет бронь, и через сколько минут. */
  step?: string;
  minutes?: number;
}

export function readHolds(raw: unknown): Hold[] {
  if (typeof raw !== "string") return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? (v as Hold[]).filter((h) => Array.isArray(h?.seats)) : [];
  } catch {
    return [];
  }
}

/** Места, которые гость может перевыбрать: свои неоплаченные. */
export const pickedSeats = (raw: unknown, ns: string): string[] =>
  readHolds(raw).flatMap((h) => (h.ns === ns && h.state === "pick" ? h.seats : []));

type Conv = BlockContext["conv"];
const write = (conv: Conv, holds: Hold[]) => {
  if (holds.length) conv.vars[HOLD] = JSON.stringify(holds);
  else delete conv.vars[HOLD];
};

const same = (a: Pick<Hold, "ns" | "seats">, b: Pick<Hold, "ns" | "seats">) =>
  a.ns === b.ns && a.seats.join() === b.seats.join();

/** Какие места в этом заказе. */
function readPicked(raw: unknown): Pick<Hold, "ns" | "seats"> | null {
  if (typeof raw !== "string") return null;
  try {
    const v = JSON.parse(raw) as Hold;
    return typeof v.ns === "string" && Array.isArray(v.seats) ? v : null;
  } catch {
    return null;
  }
}

const jobKey = (chatId: string, h: Pick<Hold, "ns" | "seats">) =>
  `${chatId}:seats:${h.ns}:${h.seats[0]}`;

function expire(conv: Conv, fx: Effects, h: Hold, now: Date) {
  if (!h.step) return;
  const at = new Date(now.getTime() + (h.minutes ?? 60) * 60_000).toISOString();
  fx.jobs.push({
    op: "put",
    job: { key: jobKey(conv.chatId, h), chatId: conv.chatId, step: h.step, at },
  });
}

/** Клиент перевёл деньги: места ждут решения продавца. Снятую бронь пробуем вернуть. */
export async function seatsReported(
  conv: Conv,
  store: BlockContext["store"],
  fx: Effects,
  raw: unknown,
) {
  const picked = readPicked(raw);
  if (!picked) return;
  const holds = readHolds(conv.vars[HOLD]);
  const found = holds.find((h) => same(h, picked) && h.state !== "sold");
  if (found) found.state = "pay";
  else {
    // Не вышло вернуть всё — ничего не держим: после «Деньги пришли» решит seats.confirm.
    const got: string[] = [];
    for (const label of picked.seats) {
      const own = holds.some((h) => h.ns === picked.ns && h.seats.includes(label));
      const r = own ? "taken" : await store.claim(seatKey(picked.ns, label), conv.chatId);
      if (r !== "taken") got.push(label);
    }
    if (got.length < picked.seats.length) {
      for (const label of got) await store.release(seatKey(picked.ns, label), conv.chatId);
      return;
    }
    holds.push({ ns: picked.ns, seats: picked.seats, state: "pay" });
  }
  write(conv, holds);
  fx.jobs.push({ op: "cancel", key: jobKey(conv.chatId, picked) });
}

/** Продавец не видит перевода: срок брони пошёл заново. */
export function seatsBack(conv: Conv, fx: Effects, raw: unknown, now: Date) {
  const picked = readPicked(raw);
  const hold = picked && readHolds(conv.vars[HOLD]).find((h) => same(h, picked));
  if (hold && hold.state === "pay") expire(conv, fx, hold, now);
}

/** Места из таблицы владельца в порядке строк: название, цена, ряд. */
async function seatRows(ctx: BlockContext, table: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let offset = 0; ; offset += 200) {
    const page = await ctx.store.listRecords(table, { offset, limit: 200 });
    out.push(...page.map((r) => r.row));
    if (page.length < 200) break;
  }
  return out;
}

function ask(ctx: BlockContext, before?: string) {
  const p = ctx.params;
  const q = new URLSearchParams({
    table: str(p.table, "seats"),
    label: str(p.label, "seat"),
    ns: seatNs(render(str(p.event, ""), ctx.conv.vars)),
    max: String(typeof p.max === "number" ? p.max : 4),
    lang: ctx.conv.lang,
  });
  if (typeof p.price === "string") q.set("price", p.price);
  if (typeof p.group === "string") q.set("group", p.group);
  if (p.general === true) q.set("general", "1");
  ctx.effects.messages.push({
    chatId: ctx.conv.chatId,
    text: [before, ctx.t(isText(p.text) ? p.text : TEXT.pick)].filter(Boolean).join("\n\n"),
    request: {
      kind: "web_app",
      text: ctx.t(isText(p.button) ? p.button : TEXT.button),
      url: `${ctx.appBase}/seats?${q.toString()}`,
    },
  });
}

function parsePick(data: string): { seats?: string[]; count?: number } | null {
  try {
    const v = JSON.parse(data) as { seats?: unknown; count?: unknown };
    if (Array.isArray(v.seats) && v.seats.every((s) => typeof s === "string"))
      return { seats: [...new Set(v.seats as string[])] };
    if (typeof v.count === "number" && Number.isInteger(v.count)) return { count: v.count };
  } catch {
    // ниже: прочитать не удалось
  }
  return null;
}

export const seatsPick: Block = {
  async run(ctx, input) {
    const p = ctx.params;
    if (!ctx.appBase) return "fail";
    if (input?.kind !== "web_app") {
      ask(ctx);
      return "wait";
    }
    const table = str(p.table, "seats");
    const labelField = str(p.label, "seat");
    const ns = seatNs(render(str(p.event, ""), ctx.conv.vars));
    const max = typeof p.max === "number" && p.max > 0 ? Math.min(p.max, 20) : 4;
    const rows = await seatRows(ctx, table);
    const byLabel = new Map(rows.map((r) => [String(r[labelField] ?? ""), r]));
    const pick = parsePick(input.data);
    const holds = readHolds(ctx.conv.vars[HOLD]);
    const kept = new Set(pickedSeats(ctx.conv.vars[HOLD], ns));
    // Уже оплаченные или проверяемые места самого гостя: ключ его, но купить их снова нельзя.
    const own = new Set(holds.flatMap((h) => (h.ns === ns && h.state !== "pick" ? h.seats : [])));
    let wanted: string[] | null = null;
    if (pick?.seats && pick.seats.length >= 1 && pick.seats.length <= max)
      wanted = pick.seats.every((s) => byLabel.has(s)) ? pick.seats : null;
    else if (p.general === true && pick?.count && pick.count >= 1 && pick.count <= max) {
      const taken = await ctx.store.claimedKeys(`seat:${ns}:`);
      const free = [...byLabel.keys()].filter(
        (l) => l && (kept.has(l) || !taken.has(seatKey(ns, l))),
      );
      wanted = free.length >= pick.count ? free.slice(0, pick.count) : null;
      if (!wanted) {
        ask(ctx, ctx.t(TEXT.soldOut));
        return "wait";
      }
    }
    if (!wanted) {
      ask(ctx, ctx.t(TEXT.badPick));
      return "wait";
    }
    // Занимаем все или ни одного: занятое кем-то другим возвращаем.
    const got: string[] = [];
    const lost: string[] = [];
    for (const label of wanted) {
      const r = own.has(label)
        ? "taken"
        : await ctx.store.claim(seatKey(ns, label), ctx.conv.chatId);
      if (r === "taken") lost.push(label);
      else got.push(label);
    }
    if (lost.length) {
      for (const label of got)
        if (!kept.has(label)) await ctx.store.release(seatKey(ns, label), ctx.conv.chatId);
      ask(ctx, ctx.t(TEXT.taken).replace("{0}", lost.join(", ")));
      return "wait";
    }
    // Прежняя неоплаченная бронь этого гостя, которой нет в новом выборе, освобождается.
    for (const prev of holds.filter((h) => h.state === "pick")) {
      for (const label of prev.seats)
        if (prev.ns !== ns || !wanted.includes(label))
          await ctx.store.release(seatKey(prev.ns, label), ctx.conv.chatId);
      ctx.effects.jobs.push({ op: "cancel", key: jobKey(ctx.conv.chatId, prev) });
    }
    const hold: Hold = {
      ns,
      seats: wanted,
      state: "pick",
      ...(typeof p.onExpire === "string" ? { step: p.onExpire } : {}),
      minutes: typeof p.holdMinutes === "number" && p.holdMinutes > 0 ? p.holdMinutes : 60,
    };
    write(ctx.conv, [...holds.filter((h) => h.state !== "pick"), hold]);
    ctx.conv.vars[PICKED] = JSON.stringify({ ns, seats: wanted });
    const priceField = typeof p.price === "string" ? p.price : null;
    const total = priceField
      ? wanted.reduce((sum, l) => sum + (Number(byLabel.get(l)?.[priceField]) || 0), 0)
      : 0;
    ctx.conv.vars[str(p.saveAs, "seats")] = {
      list: wanted.join(", "),
      count: wanted.length,
      total,
    };
    expire(ctx.conv, ctx.effects, hold, ctx.now);
    return "next";
  },
};

export const seatsConfirm: Block = {
  async run(ctx) {
    const picked = readPicked(ctx.conv.vars[PICKED]);
    if (!picked) return "next";
    const holds = readHolds(ctx.conv.vars[HOLD]);
    const mine = holds.find((h) => same(h, picked) && h.state !== "sold");
    // Своё проданное место второй раз не продаётся: деньги за него уже были.
    const sold = new Set(
      holds.flatMap((h) => (h.ns === picked.ns && h.state === "sold" ? h.seats : [])),
    );
    const got: string[] = [];
    const lost: string[] = [];
    for (const label of picked.seats)
      if (
        sold.has(label) ||
        (await ctx.store.claim(seatKey(picked.ns, label), ctx.conv.chatId)) === "taken"
      )
        lost.push(label);
      else got.push(label);
    write(ctx.conv, [
      ...holds.filter((h) => h !== mine),
      ...(got.length ? [{ ns: picked.ns, seats: got, state: "sold" as const }] : []),
    ]);
    ctx.effects.jobs.push({ op: "cancel", key: jobKey(ctx.conv.chatId, picked) });
    if (!lost.length) return "next";
    // Бронь успела сняться, место взял другой, а деньги уже пришли: решает продавец.
    ctx.effects.ownerNotes.push({
      text: ctx.owner.seatsLost(lost.join(", "), ctx.conv.chatId),
      about: "trouble",
    });
    return "fail";
  },
};

export const seatsRelease: Block = {
  async run(ctx) {
    const picked = readPicked(ctx.conv.vars[PICKED]);
    const holds = readHolds(ctx.conv.vars[HOLD]);
    const hold = picked && holds.find((h) => same(h, picked) && h.state !== "sold");
    if (!hold) return "next";
    for (const label of hold.seats)
      await ctx.store.release(seatKey(hold.ns, label), ctx.conv.chatId);
    write(
      ctx.conv,
      holds.filter((h) => h !== hold),
    );
    ctx.effects.messages.push({
      chatId: ctx.conv.chatId,
      text: ctx.t(isText(ctx.params.text) ? ctx.params.text : TEXT.released),
    });
    return "next";
  },
};
