import type { Lang } from "@/core/builder/spec";
import { render } from "../template";
import type { Block, BlockContext } from "../types";

/**
 * Блок «ticket.issue»: выдаёт билет с QR после подтверждённой оплаты. Ставится в цепочку после
 * payments.onPaid. Билет — строка таблицы (по умолчанию tickets) со статусом valid; на входе его
 * гасит сканер в приложении внутри чата, второй раз тот же билет не пройдёт.
 *
 * params:
 *   table   таблица билетов, по умолчанию tickets
 *   event   что за билет, шаблон, например "{event.name}, {event.when}"
 *   holder  на чьё имя, шаблон, по умолчанию "{name}"
 *   text    {ru,...} подпись под QR; {ticket.number}, {ticket.event}, {ticket.holder}
 *   free    true — билет без оплаты (регистрация на бесплатное событие)
 *
 * За одну оплату — один билет: ключ ticket:<payment.id> занимается атомарно, а выданный номер
 * помнит сам разговор, поэтому повтор события не выдаст второй билет.
 * Переменная ticket: number, event, holder.
 */
type Text = Partial<Record<Lang, string>>;

const DEFAULT_TEXT: Text = {
  ru: "Ваш билет {ticket.number}: {ticket.event}, на имя {ticket.holder}. Покажите этот QR на входе.",
  kk: "Сіздің билетіңіз {ticket.number}: {ticket.event}, {ticket.holder} атына. Кіреберісте осы QR-ды көрсетіңіз.",
  uz: "Chiptangiz {ticket.number}: {ticket.event}, {ticket.holder} nomiga. Kirishda ushbu QR ni ko'rsating.",
  en: "Your ticket {ticket.number}: {ticket.event}, for {ticket.holder}. Show this QR at the door.",
  ky: "Сиздин билетиңиз {ticket.number}: {ticket.event}, {ticket.holder} атына. Кирерде ушул QR'ды көрсөтүңүз.",
};

const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((s) => typeof s === "string");

/** Префикс QR билета: сканер не примет чужой код. */
export const TICKET_QR = "FFT1-";
/** Ссылка на картинку QR: адаптер канала рисует её сам, код наружу не уходит. */
export const QR_MEDIA = "qr:";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Код билета, который нельзя угадать: 20 знаков, около 100 бит случайности. */
export function ticketCode(random: (n: number) => Uint8Array = randomBytes): string {
  return [...random(20)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}

function randomBytes(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

/** Код из текста QR, который отсканировал контролёр; чужой QR — null. */
export function parseTicketQr(text: string): string | null {
  const v = text.trim();
  if (!v.startsWith(TICKET_QR)) return null;
  const code = v.slice(TICKET_QR.length);
  return /^[A-Z2-9]{20}$/.test(code) ? code : null;
}

const TICKETS = "_tickets";

export const ticketIssue: Block = {
  async run(ctx: BlockContext) {
    const p = ctx.params;
    const free = p.free === true;
    const pay = ctx.conv.vars.payment;
    const paid = typeof pay === "object" && pay !== null && pay.status === "paid";
    if (!free && !paid) return "fail";
    // Бесплатный билет — один на разговор и событие; платный — один на оплату.
    const event = render(typeof p.event === "string" ? p.event : "", ctx.conv.vars).slice(0, 200);
    const why = paid ? `pay:${String((pay as { id: unknown }).id)}` : `free:${event}`;
    const issued =
      typeof ctx.conv.vars[TICKETS] === "string" ? ctx.conv.vars[TICKETS].split(",") : [];
    if (issued.includes(why)) return "next";
    const claim = await ctx.store.claim(`ticket:${why}`, ctx.conv.chatId);
    if (claim === "taken") return "fail";
    const table = typeof p.table === "string" ? p.table : "tickets";
    const holder = render(typeof p.holder === "string" ? p.holder : "{name}", ctx.conv.vars).slice(
      0,
      120,
    );
    const number = `A-${String(await ctx.store.nextSeq(`ticket:${table}`)).padStart(4, "0")}`;
    const code = ticketCode();
    ctx.effects.rows.push({
      table,
      row: {
        id: code,
        number,
        event,
        holder,
        chat: ctx.conv.chatId,
        status: "valid",
        payment: paid ? String((pay as { id: unknown }).id) : null,
        issued_at: ctx.now.toISOString(),
      },
    });
    ctx.conv.vars[TICKETS] = [...issued, why].slice(-50).join(",");
    ctx.conv.vars.ticket = { number, event, holder };
    const text = ctx.t(isText(p.text) ? p.text : DEFAULT_TEXT);
    ctx.effects.messages.push({
      chatId: ctx.conv.chatId,
      text,
      media: { kind: "photo", url: `${QR_MEDIA}${TICKET_QR}${code}` },
    });
    return "next";
  },
};
