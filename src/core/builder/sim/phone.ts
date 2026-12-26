import { INVOICES, type OutButton, type OutMenu, type OutMessage, type OwnerNote } from "../engine";
import { bookingFreeDays } from "../engine/blocks/booking";
import { pickedSeats, seatKey } from "../engine/blocks/seats";
import type { BotSpec, Lang } from "../spec";
import { formSteps, samplePage, type AskInput, type AskStep } from "../spec/answers";
import { simChat, type SimChat } from "./chat";
import { presetConversation, type Persona } from "./preset";

/**
 * Проба бота в телефоне на экране конструктора: тот же движок, что отвечает клиентам, только
 * в памяти браузера. Ничего не пишет в базу и никому не шлёт. Продавец видит и записки себе
 * (заявки, «Деньги пришли») и может нажать их кнопки.
 */
export type PhoneLine =
  | { from: "bot"; msg: OutMessage }
  | { from: "me"; text: string }
  | { from: "owner"; note: OwnerNote };

/** Чего ждёт бот от клиента прямо сейчас. */
export type PhoneWaits =
  | Exclude<AskInput, "choice" | "many" | "rating">
  | "form"
  | "poll"
  | "seats"
  | "calendar"
  | "store"
  | null;

/** Схема мест, открытая в пробе: что можно выбрать. */
export interface PhoneSeats {
  free: string[];
  max: number;
  general: boolean;
}

/** Служебная команда пробы: открыть выбранный шаг, не начиная разговор заново. */
const HERE = "probe_from_here";

export interface PhoneOptions {
  lang: Lang;
  now?: Date;
  /** Начать с этого шага: прежние ответы подставляются примерами. */
  from?: string;
  who?: Persona;
}

export function phoneSession(given: BotSpec, o: PhoneOptions) {
  const from = o.from && Object.hasOwn(given.steps, o.from) ? o.from : undefined;
  const spec: BotSpec = from
    ? { ...given, commands: { ...given.commands, [HERE]: from } }
    : given;
  let chat: SimChat;
  let lines: PhoneLine[] = [];
  let owners = 0;
  const fresh = () => {
    chat = simChat(spec, {
      languageCode: o.lang,
      userName: o.who?.name?.trim() || "Гость",
      ...(o.now ? { now: () => o.now! } : {}),
    });
    const preset = presetConversation(spec, {
      chatId: "1001",
      lang: o.lang,
      from,
      who: o.who,
      today: (o.now ?? new Date()).toISOString(),
    });
    if (preset) chat.store.conversations.set("1001", preset);
    lines = [];
    owners = 0;
  };
  fresh();

  async function run(said: string | null, fn: () => Promise<OutMessage[]>) {
    const me: PhoneLine[] = said === null ? [] : [{ from: "me", text: said }];
    lines = [...lines, ...me];
    const all = await fn();
    // Правка на месте: сообщение меняется там, где стоит, и нажатие следа не оставляет.
    const out = all.filter((msg) => {
      const id = msg.edit?.id;
      const at = lines.findIndex((l) => l.from === "bot" && chat.outbox.idOf(l.msg) === id);
      if (id === undefined || at < 0) return true;
      lines = lines
        .filter((l) => !me.includes(l))
        .map((l, i) => (i === at ? { from: "bot", msg } : l));
      return false;
    });
    const notes = chat.outbox.ownerMessages.slice(owners);
    owners = chat.outbox.ownerMessages.length;
    lines = [
      ...lines,
      ...out.map((msg) => ({ from: "bot" as const, msg })),
      ...notes.map((note) => ({ from: "owner" as const, note })),
    ];
    return lines;
  }

  async function waits(): Promise<PhoneWaits> {
    const conv = await chat.store.getConversation("1001");
    const step = conv?.waiting ? spec.steps[conv.waiting] : undefined;
    if (step?.type === "poll") return "poll";
    if (step?.type === "block" && step.block === "seats.pick") return "seats";
    if (step?.type === "block" && step.block === "booking.slots" && step.params?.calendar === true)
      return "calendar";
    if (step?.type === "block" && step.block === "shop.cart" && step.params?.storefront === true)
      return "store";
    if (step?.type === "form") return "form";
    if (step?.type !== "ask") return null;
    // Эти отвечают кнопками под самим вопросом.
    return step.input === "choice" || step.input === "many" || step.input === "rating"
      ? null
      : step.input;
  }

  let waiting: PhoneWaits = null;
  const after = async (p: Promise<PhoneLine[]>) => {
    await p;
    waiting = await waits();
    return lines;
  };

  return {
    lines: () => lines,
    /** Чего ждёт бот: по нему экран показывает кнопку «Поделиться номером» и т. п. */
    waits: () => waiting,
    /** Кнопки последнего сообщения бота. */
    buttons: (): OutButton[] => {
      for (let i = lines.length - 1; i >= 0; i--) {
        const l = lines[i]!;
        if (l.from === "bot" && l.msg.buttons?.length) return l.msg.buttons;
      }
      return [];
    },
    /** Постоянное меню, которое сейчас стоит под полем ввода. */
    menu: (): OutMenu | null => {
      const last = [...lines]
        .reverse()
        .find((l) => l.from === "bot" && (l.msg.menu ?? l.msg.request ?? l.msg.removeKeyboard));
      return last?.from === "bot" ? (last.msg.menu ?? null) : null;
    },
    restart: () => {
      fresh();
      waiting = null;
    },
    /** Что бот уже знает о клиенте. */
    known: async () => (await chat.store.getConversation("1001"))?.vars ?? {},
    start: () =>
      from
        ? after(run(null, () => chat.command(HERE)))
        : after(run("/start", () => chat.command("start", o.who?.source))),
    say: (text: string) => after(run(text, () => chat.send(text))),
    press: (b: OutButton) => {
      const line = [...lines].reverse().find((l) => l.from === "bot" && l.msg.buttons?.includes(b));
      const msg = line?.from === "bot" ? line.msg : undefined;
      return b.data ? after(run(b.text, () => chat.pressIn(msg, b.data!))) : Promise.resolve(lines);
    },
    contact: (phone = "+77010000000") =>
      after(run(phone, () => chat.event({ kind: "contact", phone, own: true }))),
    location: () =>
      after(run("📍", () => chat.event({ kind: "location", lat: 43.238, lng: 76.945 }))),
    photo: () =>
      after(
        run("🖼", () => chat.event({ kind: "file", file: { id: "phone-photo", kind: "photo" } })),
      ),
    /** Файл, голосовое или видео: в пробе вместо настоящего — пометка. */
    file: (kind: "document" | "voice" | "video") =>
      after(
        run({ document: "📎", voice: "🎤", video: "🎬" }[kind], () =>
          chat.event({ kind: "file", file: { id: `phone-${kind}`, kind } }),
        ),
      ),
    /** Вопросы анкеты на странице: в пробе их показывает сам экран. */
    form: async (): Promise<Array<{ id: string; step: AskStep; sample: string | string[] }>> => {
      const conv = await chat.store.getConversation("1001");
      const today = (o.now ?? new Date()).toISOString();
      return formSteps(spec, conv?.waiting ?? "")
        .filter((q) => !(q.step.known && conv?.vars[q.step.saveAs] !== undefined))
        .map((q) => ({ ...q, sample: samplePage(q.step, today) }));
    },
    /** Гость заполнил страницу анкеты. */
    sendForm: (answers: Record<string, unknown>) =>
      after(run("📝", () => chat.event({ kind: "web_app", data: JSON.stringify({ answers }) }))),
    vote: (option: number) => {
      const poll = [...lines].reverse().find((l) => l.from === "bot" && l.msg.poll);
      const text = poll?.from === "bot" ? (poll.msg.poll?.options[option] ?? "") : "";
      return after(
        run(text, () =>
          chat.event({ kind: "poll", pollId: `poll${chat.outbox.polls}`, options: [option] }),
        ),
      );
    },
    /** Схема мест из последнего сообщения бота: в пробе вместо приложения — список свободных. */
    seats: async (): Promise<PhoneSeats | null> => {
      const req = [...lines]
        .reverse()
        .find((l) => l.from === "bot" && l.msg.request?.kind === "web_app");
      const url = req?.from === "bot" ? req.msg.request?.url : undefined;
      if (!url) return null;
      const q = new URL(url).searchParams;
      const ns = q.get("ns") ?? "";
      const label = q.get("label") ?? "seat";
      const conv = await chat.store.getConversation("1001");
      const mine = pickedSeats(conv?.vars._hold, ns);
      const taken = await chat.store.claimedKeys(`seat:${ns}:`);
      const rows = await chat.store.listRows(q.get("table") ?? "seats");
      const free = rows
        .map((r) => String(r[label] ?? ""))
        .filter((l) => l && (mine.includes(l) || !taken.has(seatKey(ns, l))));
      return { free, max: Number(q.get("max") ?? 4), general: q.get("general") === "1" };
    },
    /** Календарь записи: свободные дни и время, как их покажет приложение в чате. */
    calendar: async () => {
      const conv = await chat.store.getConversation("1001");
      const step = conv?.waiting ? spec.steps[conv.waiting] : undefined;
      if (!conv || step?.type !== "block" || step.block !== "booking.slots") return [];
      return bookingFreeDays({
        params: step.params ?? {},
        conv,
        store: chat.store,
        now: o.now ?? new Date(),
        appBase: "app",
      });
    },
    /** Витрина: товары с ценой из таблицы шага, как их покажет приложение в чате. */
    store: async () => {
      const conv = await chat.store.getConversation("1001");
      const step = conv?.waiting ? spec.steps[conv.waiting] : undefined;
      if (step?.type !== "block" || step.block !== "shop.cart") return [];
      const table = typeof step.params?.table === "string" ? step.params.table : "products";
      const out: Array<{ id: string; name: string; price: number }> = [];
      for (let offset = 0; ; offset += 200) {
        const page = await chat.store.listRecords(table, { offset, limit: 200 });
        for (const { id, row } of page)
          if (typeof row.price === "number" && row.name)
            out.push({ id, name: String(row.name), price: row.price });
        if (page.length < 200) break;
      }
      return out;
    },
    /** Гость собрал корзину на витрине. */
    pickItems: (items: Array<{ i: string; qty: number }>) =>
      after(
        run(`🛍 ×${items.reduce((n, x) => n + x.qty, 0)}`, () =>
          chat.event({ kind: "web_app", data: JSON.stringify({ items }) }),
        ),
      ),
    /** Гость выбрал день и время в календаре. */
    pickSlot: (date: string, time: string) =>
      after(
        run(`📅 ${date.slice(8, 10)}.${date.slice(5, 7)} ${time}`, () =>
          chat.event({ kind: "web_app", data: JSON.stringify({ date, time }) }),
        ),
      ),
    /** Гость выбрал места (или число мест без схемы). */
    pickSeats: (pick: string[] | number) =>
      after(
        run(typeof pick === "number" ? `🎟 ×${pick}` : `🎟 ${pick.join(", ")}`, () =>
          chat.event({
            kind: "web_app",
            data: JSON.stringify(typeof pick === "number" ? { count: pick } : { seats: pick }),
          }),
        ),
      ),
    /** Кнопка в записке продавцу: «Деньги пришли» и другие. */
    owner: (data: string) => after(run(null, () => chat.owner(data))),
    /** Звёзды Telegram: в пробе счёт оплачивается сразу. */
    payInvoice: () => {
      const inv = chat.outbox.invoices.at(-1);
      if (!inv) return Promise.resolve(lines);
      return after(
        run("⭐", () =>
          chat.pay({
            paymentId: `phone-${inv.id}`,
            amount: inv.amount,
            currency: inv.currency,
            provider: inv.provider,
            invoiceId: inv.id,
          }),
        ),
      );
    },
    /** Счёт Звёздами ждёт оплаты. */
    invoiceOpen: async () => {
      const rows = await chat.store.listRows(INVOICES);
      const inv = chat.outbox.invoices.at(-1);
      return Boolean(inv && rows.some((r) => String(r.id) === inv.id && r.status !== "paid"));
    },
  };
}

export type PhoneSession = ReturnType<typeof phoneSession>;
