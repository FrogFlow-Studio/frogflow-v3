import type { BotSpec, Button, Condition, Field, FieldType, LocalText, Step, Table } from "../spec";
import { filledByBot, freeId, home, setLink, stepLinks, tidyPayments, usedVars } from "./edit";
import { insertButton, MAX_BUTTONS, settleStep } from "./buttons";
import { changeable, findable, withStatuses } from "./columns";
import { addName, type Named } from "./logic";
import { giftTable, newWay, takesMoney } from "./pay";
import { rowVars } from "./settings";
import { starter, starterOne, type StarterKey } from "./starter";
import { paidBefore, stepsBefore, varsBefore, type VarInfo } from "./vars";

/**
 * Всё, что владелец добавляет в бота сам, без ИИ. Каждый вид приносит с собой нужное: таблицу,
 * запасной выход, шаг после оплаты, — поэтому бот остаётся рабочим сразу после добавления.
 */
export const PALETTE = {
  talk: ["message", "cards", "place", "contact"],
  ask: [
    "ask",
    "choice",
    "many",
    "number",
    "rating",
    "phone",
    "email",
    "iin",
    "date",
    "time",
    "period",
    "photo",
    "photos",
    "file",
    "voice",
    "video",
    "location",
    "poll",
    "form",
    "review",
  ],
  sell: [
    "booking",
    "booking_master",
    "bookings",
    "shop",
    "terms",
    "transfer",
    "card",
    "stars",
    "monthly",
    "gift",
    "seats",
    "ticket",
    "access",
  ],
  logic: ["branch", "choose", "by_time", "random", "tag", "calc", "call"],
  grow: ["quiz", "invite", "remind", "repeat", "unremind"],
  data: ["pick", "cards_table", "show", "save", "find", "change", "drop"],
  web: ["answer_ai", "send", "subscribed", "approve"],
  owner: ["notify_owner", "handoff", "end"],
} as const;
export type PaletteGroup = keyof typeof PALETTE;
export type StepKind = (typeof PALETTE)[PaletteGroup][number];
export const STEP_KINDS: StepKind[] = Object.values(PALETTE).flat();

export interface AddOptions {
  /** Часовой пояс владельца вида "+05:00": в нём бот показывает время записи. */
  utcOffset: string;
}

export interface Added {
  spec: BotSpec;
  /** Новый шаг: его владелец сейчас настраивает. */
  id: string;
  /** Последний шаг новой цепочки и его выход: сюда встанет следующий, если добавлять подряд. */
  last: string;
  lastSlot: string;
}

/** Подпись новой кнопки, которая ведёт в новый шаг. */
const BUTTON: Record<StepKind, StarterKey> = {
  message: "goMore",
  cards: "goList",
  cards_table: "goList",
  place: "goPlace",
  contact: "goContact",
  ask: "goAsk",
  choice: "goAsk",
  number: "goAsk",
  phone: "goAsk",
  date: "goAsk",
  photo: "goAsk",
  location: "goAsk",
  many: "goAsk",
  rating: "goRate",
  email: "goAsk",
  iin: "goAsk",
  time: "goAsk",
  period: "goAsk",
  photos: "goAsk",
  file: "goAsk",
  voice: "goAsk",
  video: "goAsk",
  form: "goAsk",
  review: "goAsk",
  poll: "goPoll",
  booking: "goBook",
  booking_master: "goBook",
  bookings: "goBookings",
  find: "goFind",
  change: "goMore",
  drop: "goMore",
  shop: "goShop",
  terms: "goPay",
  transfer: "goPay",
  card: "goPay",
  stars: "goPay",
  monthly: "goWeekly",
  gift: "goGift",
  seats: "goSeats",
  ticket: "goTicket",
  access: "goAccess",
  quiz: "goQuiz",
  invite: "goInvite",
  remind: "goRemind",
  pick: "goList",
  show: "goList",
  save: "goAsk",
  branch: "goMore",
  choose: "goMore",
  by_time: "goMore",
  random: "goMore",
  tag: "goMore",
  calc: "goMore",
  call: "goAsk",
  repeat: "goWeekly",
  unremind: "goMore",
  answer_ai: "goQuestion",
  send: "goMore",
  subscribed: "goAccess",
  approve: "goAccess",
  notify_owner: "goAsk",
  handoff: "goHuman",
  end: "goMore",
};

/** Выход «новая кнопка» есть у сообщения, пока Telegram принимает ещё одну. */
export const NEW_BUTTON = "button:new";
export const hasRoomForButton = (step: Step | undefined): boolean =>
  step?.type === "message" && (step.buttons?.length ?? 0) < MAX_BUTTONS;

const answerKind = (v: VarInfo) => v.from !== null && v.kind !== "photo";

/** Описание, которое достраивают по частям. Старое не меняется: каждое действие берёт копию. */
class Sheet {
  constructor(
    public spec: BotSpec,
    /** Куда разговор идёт после новой цепочки. */
    readonly cont: string,
    /** Шаги, которые уже позади, и что о клиенте известно. */
    readonly before: Set<string>,
    readonly vars: VarInfo[],
    readonly paid: boolean,
    /** Найденные раньше строки, которые бот может поменять. */
    readonly rows: Array<{ name: string; table: string }> = [],
  ) {}

  text = (key: StarterKey) => starter(this.spec, key);

  step(step: Step): string {
    const id = freeId(this.spec.steps, "step");
    this.spec = { ...this.spec, steps: { ...this.spec.steps, [id]: step } };
    return id;
  }

  table(prefix: string, table: Table): string {
    const id = Object.hasOwn(this.spec.tables, prefix) ? freeId(this.spec.tables, prefix) : prefix;
    this.spec = { ...this.spec, tables: { ...this.spec.tables, [id]: table } };
    return id;
  }

  field = (type: FieldType, label: StarterKey, required?: boolean): Field => ({
    type,
    label: this.text(label),
    ...(required ? { required } : {}),
  });

  /** Готовая метка или счётчик; нет ни одного — заводим первый. */
  name(kind: Named, label: StarterKey): string {
    const known = Object.keys(this.spec[kind] ?? {})[0];
    if (known) return known;
    const made = addName(this.spec, kind, starterOne(this.spec, label))!;
    this.spec = made.spec;
    return made.key;
  }

  /** Конец без слов: разговор просто останавливается. */
  quiet(): string {
    const found = Object.entries(this.spec.steps).find(([, s]) => s.type === "end" && !s.text);
    return found?.[0] ?? this.step({ type: "end" });
  }

  say = (key: StarterKey, next: string) =>
    this.step({ type: "message", text: this.text(key), next });

  saveAs = (prefix: string) => freeId(usedVars(this.spec), prefix);

  /** Запасной выход блока: если не вышло, клиенту отвечает человек. */
  human(): string {
    const found = Object.entries(this.spec.steps).find(([, s]) => s.type === "handoff");
    return found?.[0] ?? this.step({ type: "handoff", text: this.text("human") });
  }

  hasBefore = (block: string) =>
    [...this.before].some((id) => {
      const s = this.spec.steps[id];
      return s?.type === "block" && s.block === block;
    });

  /** Одинаковая строка на всех языках: она из одних переменных. */
  same = (value: string): LocalText =>
    Object.fromEntries(this.spec.bot.languages.map((l) => [l, value]));

  /** Заголовок и строки под ним: записка продавцу. */
  withLines = (key: StarterKey, lines: string[]): LocalText =>
    Object.fromEntries(
      Object.entries(this.text(key)).map(([l, v]) => [l, [v, ...lines].join("\n")]),
    );

  fill = (key: StarterKey, value: string): LocalText =>
    Object.fromEntries(
      Object.entries(this.text(key)).map(([l, v]) => [l, v!.replace("{0}", value)]),
    );
}

interface Chain {
  id: string;
  last?: string;
  lastSlot?: string;
}

/** Сумма счёта: готовый расчёт, итог мест или заказа, цена выбранной строки, иначе число, которое впишут. */
function amount(b: Sheet): string | number {
  const has = (ref: string) => b.vars.find((v) => v.ref === ref);
  const bill = [...b.vars].reverse().find((v) => v.key === "bill.now");
  const total = bill ?? has("seats.total") ?? has("order.total");
  if (total) return `{${total.ref}}`;
  for (const v of [...b.vars].reverse()) {
    const step = v.from ? b.spec.steps[v.from] : undefined;
    const [, field] = v.ref.split(".");
    if (step?.type === "pick" && field && b.spec.tables[step.from]?.fields[field]?.type === "money")
      return `{${v.ref}}`;
  }
  return 5000;
}

/** Места, которые клиент выбрал раньше, закрепляет оплата: иначе бронь снимется сама. */
function confirmSeats(b: Sheet, next: string): string {
  if (!b.hasBefore("seats.pick") || b.hasBefore("seats.confirm")) return next;
  return b.step({ type: "block", block: "seats.confirm", next, onFail: b.human() });
}

function transfer(b: Sheet, to: string, title = b.text("payTitle"), sum = amount(b)): Chain {
  const onFail = b.human();
  const thanks = b.step({ type: "message", text: b.text("paid"), next: to });
  const id = b.step({
    type: "block",
    block: "pay.transfer",
    params: {
      product: "item",
      title,
      amount: sum,
      currency: "KZT",
      to: b.text("payTo"),
      onPaid: confirmSeats(b, thanks),
    },
    onFail,
  });
  return { id, last: thanks };
}

/** Счёт картой или Звёздами: дальше разговор идёт сам, когда деньги пришли. */
function invoice(b: Sheet, params: Record<string, unknown>): Chain {
  const onFail = b.human();
  const thanks = b.step({ type: "message", text: b.text("paid"), next: b.cont });
  const id = b.step({
    type: "block",
    block: "pay.invoice",
    params: { product: "item", ...params, onPaid: confirmSeats(b, thanks) },
    onFail,
  });
  return { id, last: thanks };
}

function owned(b: Sheet): { table: string; label: string } {
  const filled = filledByBot(b.spec);
  for (const [key, t] of Object.entries(b.spec.tables)) {
    const label = Object.entries(t.fields).find(([, f]) => f.type === "text")?.[0];
    if (label && t.rows?.length && !filled.has(key)) return { table: key, label };
  }
  const table = b.table("list", {
    label: b.text("list"),
    fields: { name: b.field("text", "name", true), price: b.field("money", "price") },
    rows: [{ name: starterOne(b.spec, "item"), price: null }],
  });
  return { table, label: "name" };
}

/** Имя клиента и его ответы. */
const answers = (vars: VarInfo[]) => ["user.name", ...picked(vars).map((v) => v.ref)];

/** Это в записку и таблицу само не идёт: промежуточные числа и то, что видно в журнале оплат. */
const HIDDEN = new Set([
  "invoice.currency",
  "invoice.amount",
  "invite.count",
  "bill.now",
  "bill.discount",
  "bill.delivery",
  "bill.tip",
  "bill.code",
  "gift.code",
  "gift.sum",
  "gift.until",
]);

/** Из выбранной строки таблицы в записку и таблицу идёт её название, а не все столбцы. */
function picked(vars: VarInfo[]): VarInfo[] {
  const rows = new Set<string>();
  return vars.filter(answerKind).filter((v) => {
    if (v.key) return !HIDDEN.has(v.key);
    const [name, field] = v.ref.split(".");
    if (!field || field === "map") return true;
    if (rows.has(name!)) return false;
    rows.add(name!);
    return true;
  });
}

const FIELD: Record<VarInfo["kind"], Exclude<FieldType, "ref">> = {
  text: "text",
  number: "number",
  choice: "text",
  photo: "text",
  place: "text",
};

const SYS_LABEL: Record<string, StarterKey> = {
  "user.name": "client",
  "booking.date": "day",
  "booking.time": "time",
  "order.items": "items",
  "order.number": "number",
  "order.total": "total",
  "quiz.result_text": "result",
  "quiz.score": "score",
  "seats.list": "seats",
  "seats.total": "total",
  "seats.count": "number",
  "ticket.number": "number",
  "bill.total": "total",
  "bill.rest": "rest",
  "bill.delivery_name": "delivery",
  "bill.address": "address",
};

const ask = (input: Extract<Step, { type: "ask" }>["input"], text: StarterKey, name: string) =>
  function build(b: Sheet): Chain {
    const choices = [
      { value: "option_1", text: b.text("optionA") },
      { value: "option_2", text: b.text("optionB") },
    ];
    return {
      id: b.step({
        type: "ask",
        text: b.text(text),
        input,
        ...(input === "choice" || input === "many" ? { choices } : {}),
        ...(input === "date" ? { calendar: true, check: { min: 0 } } : {}),
        ...(input === "period" ? { check: { min: 0 } } : {}),
        saveAs: b.saveAs(name),
        next: b.cont,
      }),
    };
  };

/** Запись на услугу; who — сначала к кому: у каждого мастера своё время и свой отпуск. */
function booking(b: Sheet, o: AddOptions, who: boolean): Chain {
  const services = b.table("services", {
    label: b.text("services"),
    fields: {
      name: b.field("text", "name", true),
      price: b.field("money", "price"),
      minutes: b.field("number", "minutes"),
    },
    rows: [{ name: starterOne(b.spec, "service"), price: 5000, minutes: 60 }],
  });
  const bookings = b.table("bookings", {
    label: b.text("bookings"),
    fields: {
      date: b.field("text", "day"),
      time: b.field("text", "time"),
      service: b.field("text", "services"),
      ...(who ? { resource: b.field("text", "master") } : {}),
    },
  });
  const masters = who
    ? b.table("masters", {
        label: b.text("masters"),
        fields: { name: b.field("text", "master", true), days_off: b.field("text", "daysOff") },
        rows: [{ name: starterOne(b.spec, "masterName"), days_off: null }],
      })
    : null;
  const master = b.saveAs("master");
  const service = b.saveAs("service");
  const onFail = b.human();
  const done = b.step({
    type: "message",
    text: b.fill("booked", `{${service}.name}`),
    next: b.cont,
  });
  const notify = b.step({
    type: "notify_owner",
    text: b.withLines("newBooking", [
      `{${service}.name}, {booking.date} {booking.time}`,
      ...(who ? [`{${master}.name}`] : []),
      ...answers(b.vars).map((r) => `{${r}}`),
    ]),
    next: done,
  });
  const slot = b.step({
    type: "block",
    block: "booking.slots",
    params: {
      table: bookings,
      service,
      ...(who ? { resource: `{${master}.name}`, daysOffField: "days_off" } : {}),
      durationField: "minutes",
      durationMinutes: 60,
      stepMinutes: 30,
      workDays: [1, 2, 3, 4, 5, 6],
      open: "10:00",
      close: "19:00",
      daysAhead: 7,
      utcOffset: o.utcOffset,
    },
    next: notify,
    onFail,
  });
  const id = b.step({
    type: "pick",
    text: b.text("whatService"),
    from: services,
    label: "name",
    saveAs: service,
    next: masters
      ? b.step({
          type: "pick",
          text: b.text("whatMaster"),
          from: masters,
          label: "name",
          saveAs: master,
          next: slot,
        })
      : slot,
  });
  return { id, last: done };
}

/** null — здесь такому шагу нечего делать (нет ответа для развилки, нет напоминания). */
const BUILD: Record<StepKind, (b: Sheet, o: AddOptions) => Chain | null> = {
  message: (b) => ({ id: b.step({ type: "message", text: b.text("message"), next: b.cont }) }),
  cards: (b) => ({
    id: b.step({
      type: "cards",
      items: [
        { value: "card_1", text: b.text("cardA") },
        { value: "card_2", text: b.text("cardB") },
      ],
      choose: b.text("choose"),
      saveAs: b.saveAs("card"),
      next: b.cont,
    }),
  }),
  cards_table: (b) => {
    const { table, label } = owned(b);
    const saveAs = b.saveAs("item");
    const price = Object.entries(b.spec.tables[table]!.fields).find(([, f]) => f.type === "money");
    return {
      id: b.step({
        type: "cards",
        from: table,
        text: b.same(
          [`**{${saveAs}.${label}}**`, ...(price ? [`{${saveAs}.${price[0]}}`] : [])].join("\n"),
        ),
        choose: b.text("choose"),
        saveAs,
        next: b.cont,
      }),
    };
  },
  place: (b) => ({
    id: b.step({
      type: "place",
      lat: 43.238949,
      lng: 76.889709,
      title: b.text("placeName"),
      address: b.text("placeAddress"),
      next: b.cont,
    }),
  }),
  contact: (b) => ({
    id: b.step({ type: "contact", phone: "+7 700 000 00 00", name: "‹Имя›", next: b.cont }),
  }),
  ask: ask("text", "question", "answer"),
  choice: ask("choice", "question", "choice"),
  number: ask("number", "question", "number"),
  phone: ask("phone", "phone", "phone"),
  date: ask("date", "date", "date"),
  photo: ask("photo", "photo", "photo"),
  location: ask("location", "location", "place"),
  many: ask("many", "manyText", "picked"),
  rating: ask("rating", "ratingText", "rating"),
  email: ask("email", "email", "email"),
  iin: ask("iin", "iin", "iin"),
  time: ask("time", "timeText", "time"),
  period: ask("period", "period", "period"),
  photos: ask("photos", "photos", "photos"),
  file: ask("file", "file", "file"),
  voice: ask("voice", "voice", "voice"),
  video: ask("video", "video", "video"),
  // Анкета приходит с двумя вопросами и итогом: остальные вопросы владелец добавит между ними.
  form: (b) => {
    const review = b.step({ type: "review", text: b.text("reviewText"), next: b.cont });
    const phone = b.step({
      type: "ask",
      text: b.text("phoneShort"),
      input: "phone",
      saveAs: b.saveAs("phone"),
      next: review,
    });
    const first = b.step({
      type: "ask",
      text: b.text("question"),
      input: "text",
      saveAs: b.saveAs("answer"),
      next: phone,
    });
    return {
      id: b.step({ type: "form", text: b.text("formText"), next: first }),
      last: review,
    };
  },
  review: (b) =>
    [...b.before].some((id) => b.spec.steps[id]?.type === "ask")
      ? { id: b.step({ type: "review", text: b.text("reviewText"), next: b.cont }) }
      : null,
  poll: (b) => ({
    id: b.step({
      type: "poll",
      text: b.text("question"),
      options: [
        { value: "option_1", text: b.text("optionA") },
        { value: "option_2", text: b.text("optionB") },
      ],
      saveAs: b.saveAs("poll"),
      next: b.cont,
    }),
  }),

  booking: (b, o) => booking(b, o, false),
  booking_master: (b, o) => booking(b, o, true),

  shop: (b) => {
    const products = b.table("products", {
      label: b.text("products"),
      fields: {
        name: b.field("text", "name", true),
        price: b.field("money", "price", true),
        description: b.field("text", "description"),
        photo: b.field("text", "photoField"),
      },
      rows: [{ name: starterOne(b.spec, "product"), price: 5000, description: "", photo: "" }],
    });
    const orders = b.table("orders", {
      label: b.text("orders"),
      fields: {
        number: b.field("number", "number"),
        items: b.field("text", "items"),
        total: b.field("money", "total"),
      },
    });
    const onFail = b.human();
    const phone = b.saveAs("phone");
    const done = b.step({ type: "message", text: b.text("orderDone"), next: b.cont });
    const notify = b.step({
      type: "notify_owner",
      text: b.withLines("newOrder", ["{user.name}", `{${phone}}`]),
      next: done,
    });
    const contact = b.step({
      type: "ask",
      text: b.text("phone"),
      input: "phone",
      saveAs: phone,
      next: notify,
    });
    const id = b.step({
      type: "block",
      block: "shop.cart",
      params: { table: products, ordersTable: orders, currency: "KZT", storefront: true },
      next: contact,
      onFail,
    });
    return { id, last: done };
  },

  transfer: (b) => transfer(b, b.cont),

  card: (b) => invoice(b, { title: b.text("payTitle"), amount: amount(b), currency: "KZT" }),

  stars: (b) => invoice(b, { title: b.text("payTitle"), amount: 100, currency: "XTR" }),

  monthly: (b) =>
    invoice(b, { title: b.text("monthlyTitle"), amount: 100, currency: "XTR", monthly: true }),

  terms: (b) => {
    const saveAs = b.saveAs("bill");
    const now = `{${saveAs}.now}`;
    const pay = b.spec.steps[b.cont];
    const params = (sum: unknown, currency: unknown) => ({
      amount: sum,
      currency,
      ...(b.vars.some((v) => v.key === "order.total")
        ? { delivery: [newWay(b.spec, []), newWay(b.spec, [newWay(b.spec, [])])] }
        : {}),
      saveAs,
    });
    // Оплата уже стоит дальше: она возьмёт итог расчёта вместо прежней суммы.
    if (takesMoney(pay) && !pay.params?.monthly && !/\.now\}$/.test(String(pay.params?.amount))) {
      const next = { ...pay, params: { ...pay.params, amount: now } };
      const into = Object.values(b.spec.steps).flatMap((s) =>
        stepLinks(s).filter((l) => l.to === b.cont),
      );
      const onFail = b.human();
      // В ту же оплату приходят и другим путём, без расчёта: ему остаётся прежняя.
      const to = into.length > 1 ? b.step(next) : b.cont;
      if (to === b.cont) b.spec = { ...b.spec, steps: { ...b.spec.steps, [to]: next } };
      const currency = pay.params?.currency ?? (pay.block === "pay.invoice" ? "XTR" : "KZT");
      return {
        id: b.step({
          type: "block",
          block: "pay.terms",
          params: params(pay.params?.amount, currency),
          next: to,
          onFail,
        }),
      };
    }
    const sum = amount(b);
    const paid = transfer(b, b.cont, undefined, now);
    const id = b.step({
      type: "block",
      block: "pay.terms",
      params: params(sum, "KZT"),
      next: paid.id,
      onFail: b.human(),
    });
    return { id, last: paid.last! };
  },

  gift: (b) => {
    const onFail = b.human();
    const { spec, key } = giftTable(b.spec);
    b.spec = spec;
    const issue = b.step({
      type: "block",
      block: "gift.issue",
      params: { table: key },
      next: b.cont,
      onFail,
    });
    // Сертификат выдаётся только за деньги: без оплаты сначала встаёт перевод.
    if (b.paid) return { id: issue };
    return { id: transfer(b, issue, b.text("giftTitle"), 5000).id, last: issue };
  },

  seats: (b) => {
    const seats = b.table("seats", {
      label: b.text("seats"),
      fields: {
        seat: b.field("text", "seat", true),
        row: b.field("text", "row"),
        price: b.field("money", "price", true),
      },
      rows: [1, 2].flatMap((row) =>
        [1, 2, 3].map((n) => ({ seat: `${row}-${n}`, row: String(row), price: 5000 })),
      ),
    });
    const onFail = b.human();
    const quiet = b.step({ type: "end" });
    const release = b.step({ type: "block", block: "seats.release", next: quiet });
    const thanks = b.step({ type: "message", text: b.text("paid"), next: b.cont });
    const confirm = b.step({ type: "block", block: "seats.confirm", next: thanks, onFail });
    const pay = b.step({
      type: "block",
      block: "pay.transfer",
      params: {
        product: "seats",
        title: b.same("{seats.list}"),
        amount: "{seats.total}",
        currency: "KZT",
        to: b.text("payTo"),
        onPaid: confirm,
      },
      onFail,
    });
    const id = b.step({
      type: "block",
      block: "seats.pick",
      params: { table: seats, price: "price", group: "row", max: 4, onExpire: release },
      next: pay,
      onFail,
    });
    return { id, last: thanks };
  },

  ticket: (b) => {
    const seats = b.vars.find((v) => v.key === "seats.list");
    const row = picked(b.vars).find((v) => v.from && b.spec.steps[v.from]?.type === "pick");
    const event = seats ?? row;
    return {
      id: b.step({
        type: "block",
        block: "ticket.issue",
        params: {
          event: event ? `{${event.ref}}` : starterOne(b.spec, "eventName"),
          holder: "{user.name}",
          ...(b.paid ? {} : { free: true }),
        },
        next: b.cont,
        onFail: b.human(),
      }),
    };
  },

  access: (b) => {
    const onFail = b.human();
    const access = b.step({
      type: "block",
      block: "access.invite",
      params: { channel: starterOne(b.spec, "channel") },
      next: b.cont,
      onFail,
    });
    // Доступ выдаётся только после оплаты: без неё сначала встаёт перевод.
    if (b.paid) return { id: access };
    return { id: transfer(b, access).id, last: access };
  },

  quiz: (b) => {
    const results = b.table("results", {
      label: b.text("results"),
      fields: { result_text: b.field("text", "result"), score: b.field("number", "score") },
    });
    const show = b.step({ type: "message", text: b.same("{quiz.result_text}"), next: b.cont });
    const id = b.step({
      type: "block",
      block: "quiz.run",
      params: {
        questions: [
          {
            text: b.text("question"),
            options: [
              { text: b.text("optionA"), score: 0 },
              { text: b.text("optionB"), score: 1 },
            ],
          },
        ],
        results: [
          { min: 0, key: "low", text: b.text("quizLow") },
          { min: 1, key: "high", text: b.text("quizHigh") },
        ],
        table: results,
      },
      next: show,
      onFail: b.human(),
    });
    return { id, last: show };
  },

  bookings: (b) => ({ id: b.step({ type: "block", block: "booking.mine", next: b.cont }) }),

  invite: (b) => ({
    id: b.step({ type: "block", block: "invite.link", next: b.cont, onFail: b.human() }),
  }),

  remind: (b) => {
    const booking = b.vars.some((v) => v.key === "booking.date");
    const run = b.step({
      type: "end",
      text: b.text(booking ? "remindBooking" : "remindLater"),
    });
    return {
      id: b.step({
        type: "schedule",
        at: booking ? "{booking.starts_at}" : "now",
        offsetMinutes: booking ? -120 : 1440,
        run,
        next: b.cont,
      }),
    };
  },

  unremind: (b) => {
    const found = Object.entries(b.spec.steps).find(([, s]) => s.type === "schedule");
    if (!found || found[1].type !== "schedule") return null;
    return {
      id: b.step({ type: "unschedule", key: found[1].key ?? found[0], next: b.cont }),
    };
  },

  pick: (b) => {
    const { table, label } = owned(b);
    return {
      id: b.step({
        type: "pick",
        text: b.text("chooseOne"),
        from: table,
        label,
        saveAs: b.saveAs("item"),
        next: b.cont,
      }),
    };
  },

  show: (b) => {
    const { table } = owned(b);
    const columns = Object.keys(b.spec.tables[table]!.fields).slice(0, 3);
    return {
      id: b.step({
        type: "block",
        block: "table.show",
        params: {
          table,
          columns,
          headers: columns.map((c) => b.spec.tables[table]!.fields[c]!.label),
          text: b.spec.tables[table]!.label,
        },
        next: b.cont,
        onFail: b.human(),
      }),
    };
  },

  // Спрашиваем, что искать, и ищем: по телефону, если он есть в таблице, иначе по первому столбцу.
  find: (b) => {
    const table = changeable(b.spec)[0] ?? findable(b.spec)[0] ?? owned(b).table;
    const fields = Object.entries(b.spec.tables[table]!.fields);
    const [by, f] =
      fields.find(([, x]) => x.type === "phone") ??
      fields.find(([, x]) => x.type === "text") ??
      fields[0]!;
    const what = b.saveAs("search");
    const none = b.say("foundNone", b.cont);
    const saveAs = b.saveAs("found");
    const find = b.step({
      type: "block",
      block: "table.find",
      params: { table, by, value: `{${what}}`, label: fields[0]![0], saveAs },
      next: b.cont,
      onFail: none,
    });
    const tel = f.type === "phone";
    const id = b.step({
      type: "ask",
      text: b.text(tel ? "findPhone" : "findText"),
      input: tel ? "phone" : "text",
      saveAs: what,
      next: find,
    });
    return { id, last: find };
  },

  // Менять можно только найденную строку: без шага «Найти строку» выше нечего.
  change: (b) => {
    const row = b.rows.at(-1);
    if (!row) return null;
    const status = Object.entries(b.spec.tables[row.table]!.fields).find(
      ([, f]) => f.type === "status",
    );
    const to = status?.[1].options?.at(-1)?.value;
    return {
      id: b.step({
        type: "block",
        block: "table.change",
        params: { table: row.table, row: row.name, set: status && to ? { [status[0]]: to } : {} },
        next: b.cont,
        onFail: b.human(),
      }),
    };
  },

  drop: (b) => {
    const row = b.rows.at(-1);
    if (!row) return null;
    return {
      id: b.step({
        type: "block",
        block: "table.drop",
        params: { table: row.table, row: row.name },
        next: b.cont,
        onFail: b.human(),
      }),
    };
  },

  save: (b) => {
    const fields: Record<string, Field> = { name: b.field("text", "client") };
    const values: Record<string, string> = { name: "{user.name}" };
    for (const v of picked(b.vars)) {
      const key = freeId(fields, "col");
      const label = v.key ? b.text(SYS_LABEL[v.key] ?? "result") : v.label!;
      const from = v.from ? b.spec.steps[v.from] : undefined;
      const tel = from?.type === "ask" && from.input === "phone";
      fields[key] = { type: tel ? "phone" : FIELD[v.kind], label: short(label) };
      values[key] = `{${v.ref}}`;
    }
    const table = b.table("answers", { label: b.text("answers"), fields });
    return { id: b.step({ type: "save", table, values, next: b.cont }) };
  },

  branch: (b) => {
    const { rule } = lastAnswer(b);
    const then = b.say("message", b.cont);
    const id = b.step({ type: "branch", if: rule, then, else: b.cont });
    return { id, last: then };
  },

  // Спросили вариант — ветка на каждый ответ; иначе одна, остальные владелец добавит.
  choose: (b) => {
    const { rule, options } = lastAnswer(b);
    const rules: Condition[] = options?.length
      ? options.slice(0, 5).map((o) => ({ ...rule, op: "eq", value: o.value }))
      : [rule];
    const cases = rules.map((r) => ({
      mode: "all" as const,
      if: [r],
      go: b.say("message", b.cont),
    }));
    return { id: b.step({ type: "choose", cases, else: b.cont }), last: cases[0]!.go };
  },

  by_time: (b) => {
    const closed = b.say("closedNow", b.cont);
    const clock = { var: "now", field: "clock" };
    const id = b.step({
      type: "choose",
      cases: [
        {
          mode: "all",
          if: [
            { ...clock, op: "gte", value: 900 },
            { ...clock, op: "lt", value: 1800 },
          ],
          go: b.cont,
        },
      ],
      else: closed,
    });
    return { id, last: id };
  },

  random: (b) => {
    const options = [1, 2].map(() => ({ share: 50, go: b.say("message", b.cont) }));
    return { id: b.step({ type: "random", options }), last: options[0]!.go };
  },

  tag: (b) => {
    const add = [b.name("tags", "tagName")];
    return { id: b.step({ type: "tag", add, next: b.cont }) };
  },

  calc: (b) => {
    const set = b.name("counters", "counterName");
    return { id: b.step({ type: "calc", set, expr: `{calc.${set}} + 1`, next: b.cont }) };
  },

  // Общий кусок уже есть — зовём его; нет — заводим из одного вопроса.
  call: (b) => {
    const known = Object.values(b.spec.steps).find((s) => s.type === "call");
    const run =
      known?.type === "call"
        ? known.run
        : b.step({
            type: "ask",
            text: b.text("question"),
            input: "text",
            saveAs: b.saveAs("answer"),
            next: b.quiet(),
          });
    const id = b.step({ type: "call", run, next: b.cont });
    return { id, last: id, lastSlot: "next" };
  },

  repeat: (b) => {
    const run = b.say("repeatText", b.quiet());
    const id = b.step({
      type: "schedule",
      at: "now",
      offsetMinutes: 0,
      time: "10:00",
      weekday: 1,
      repeat: "week",
      run,
      next: b.cont,
    });
    return { id };
  },

  // Сведения знает только владелец: пока он их не напишет, бота не запустить.
  answer_ai: (b) => ({
    id: b.step({
      type: "block",
      block: "ai.answer",
      params: { text: b.text("askAi"), facts: starterOne(b.spec, "aiFacts") },
      next: b.cont,
      onFail: b.human(),
    }),
  }),

  // Адрес знает только владелец. Поля сразу собраны из того, что бот уже спросил.
  send: (b) => ({
    id: b.step({
      type: "block",
      block: "web.send",
      params: {
        url: starterOne(b.spec, "serviceUrl"),
        fields: [
          { name: fieldName(b, "user.name"), value: "{user.name}" },
          ...picked(b.vars).map((v) => ({ name: fieldName(b, v), value: `{${v.ref}}` })),
        ].slice(0, 30),
        saveAs: b.saveAs("reply"),
      },
      next: b.cont,
    }),
  }),

  subscribed: (b) => ({
    id: b.step({
      type: "block",
      block: "channel.member",
      params: { channel: starterOne(b.spec, "channel") },
      next: b.cont,
      onFail: b.human(),
    }),
  }),

  approve: (b) => {
    const onFail = b.step({ type: "end", text: b.text("joinOff") });
    return { id: b.step({ type: "block", block: "access.approve", next: b.cont, onFail }) };
  },

  notify_owner: (b) => {
    const photo = b.vars.filter((v) => v.kind === "photo").at(-1);
    return {
      id: b.step({
        type: "notify_owner",
        text: b.withLines(
          "newRequest",
          answers(b.vars).map((r) => `{${r}}`),
        ),
        ...(photo ? { photo: photo.ref } : {}),
        next: b.cont,
      }),
    };
  },
  handoff: (b) => ({ id: b.step({ type: "handoff", text: b.text("human") }) }),
  end: (b) => ({ id: b.step({ type: "end", text: b.text("thanks") }) }),
};

/** Условие про последний ответ клиента: с него развилка начинается. */
function lastAnswer(b: Sheet): { rule: Condition; options: Array<{ value: string }> | undefined } {
  const at = b.vars.filter(answerKind).at(-1);
  const [name, field] = at?.ref.split(".") ?? ["user"];
  const step = at?.from ? b.spec.steps[at.from] : undefined;
  const options =
    step?.type === "ask"
      ? step.choices
      : step?.type === "poll"
        ? step.options
        : step?.type === "cards"
          ? step.items
          : step?.type === "message"
            ? step.buttons?.flatMap((x) => (x.set && x.set.as === name ? [x.set] : []))
            : undefined;
  const about = { var: name!, ...(field && field !== "map" ? { field } : {}) };
  // Галочки: условие про один вариант, а не про весь ответ.
  if (step?.type === "ask" && step.input === "many" && options?.[0])
    return { rule: { var: name!, field: options[0].value, op: "set" }, options: undefined };
  const rule: Condition = options?.[0]
    ? { ...about, op: "eq", value: options[0].value }
    : at?.kind === "number"
      ? { ...about, op: "gte", value: 1 }
      : { ...about, op: "set" };
  return { rule, options };
}

/** Как назвать поле в чужом сервисе: словами владельца, на основном языке бота. */
function fieldName(b: Sheet, v: VarInfo | "user.name"): string {
  const own = typeof v === "string" ? null : v;
  const key = own ? own.key : "user.name";
  const label = key ? b.text(SYS_LABEL[key] ?? "result") : short(own!.label!);
  return label[b.spec.bot.defaultLanguage] || (own?.ref ?? "name");
}

/** Название столбца из вопроса: без знака вопроса и ‹кавычек›, которые заполняют в самом вопросе. */
const short = (label: LocalText): LocalText =>
  Object.fromEntries(
    Object.entries(label).map(([l, v]) => [
      l,
      (v ?? "").replace(/[‹›]/g, "").split(/[?\n]/)[0]!.trim().slice(0, 40),
    ]),
  );

/**
 * Добавить шаг на выход slot шага after; прежнее продолжение идёт за новой цепочкой.
 * slot "button:new" заводит под сообщением новую кнопку. null — сюда такой шаг не ставится.
 */
export function addStep(
  spec: BotSpec,
  after: string,
  slot: string,
  kind: StepKind,
  o: AddOptions,
): Added | null {
  const from = spec.steps[after];
  if (!from) return null;
  const fresh = slot === NEW_BUTTON;
  const link = stepLinks(from).find((l) => l.slot === slot);
  if (fresh ? !hasRoomForButton(from) : !link) return null;
  const back = link?.to ? { spec, id: link.to } : home(spec, ...(fresh ? [] : [after]));
  const before = new Set([after, ...stepsBefore(spec, after)]);
  // Что известно после шага after: всё, что было до него, и его собственный ответ.
  const probe = "\0";
  const seen = {
    ...spec,
    steps: {
      ...spec.steps,
      [probe]: { type: "end" as const },
      [after]: link ? setLink(from, slot, probe) : from,
    },
  };
  const vars = link ? varsBefore(seen, probe) : varsBefore(spec, after);
  const b = new Sheet(
    back.spec,
    back.id,
    before,
    vars,
    paidBefore(link ? seen : spec, link ? probe : after),
    link ? rowVars(seen, probe) : rowVars(spec, after),
  );
  const made = BUILD[kind](b, o);
  if (!made) return null;
  const button: Button = { text: b.text(BUTTON[kind]), go: made.id };
  const wired =
    fresh && from.type === "message"
      ? { ...from, buttons: insertButton(spec, from, button) }
      : setLink(from, slot, made.id);
  const last = made.last ?? made.id;
  b.spec = withStatuses(
    b.spec,
    Object.keys(b.spec.tables).filter((k) => !Object.hasOwn(spec.tables, k)),
  );
  return {
    id: made.id,
    last,
    lastSlot: made.lastSlot ?? stepLinks(b.spec.steps[last]!)[0]?.slot ?? "next",
    spec: tidyPayments(
      slot.startsWith("button:")
        ? settleStep(spec, { ...b.spec, steps: { ...b.spec.steps, [after]: wired } }, after)
        : { ...b.spec, steps: { ...b.spec.steps, [after]: wired } },
    ),
  };
}
