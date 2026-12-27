import { z } from "zod/v4";
import { safeWebhookUrl } from "@/core/crm/safe-url";
import { LocalText } from "./schema";

/**
 * Параметры готовых блоков. Блок прощает пропуски (берёт значение по умолчанию), поэтому
 * опечатка в имени молча дала бы не тот график или не ту цену: лишний ключ здесь ошибка.
 * По этим же схемам ИИ узнаёт, что умеет блок, так что подсказка не отстаёт от кода.
 */
const Id = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const Hm = z.string().regex(/^([01]?\d|2[0-4]):[0-5]\d$/);
const Minutes = z
  .number()
  .int()
  .positive()
  .max(24 * 60);
const Amount = z.union([
  z.number().positive(),
  z.string().regex(/^\{[a-z0-9_]+(\.[a-z0-9_]+)?\}$/),
]);
const Channel = z
  .string()
  // ‹…› — место, которое владелец ещё не заполнил: сохранить можно, запустить нельзя (blanks).
  .regex(/^(-100\d{3,}|@[A-Za-z][A-Za-z0-9_]{3,}|‹[^›]+›)$/, "id канала вида -100… или @имя");

const invoice = {
  product: z.string().min(1).max(60),
  title: LocalText,
  amount: Amount,
  saveAs: Id.optional(),
  /** Шаг после подтверждённой оплаты именно этого счёта; без него — payments.onPaid. */
  onPaid: Id.optional(),
  remindAfter: z.number().int().min(1).max(10080).optional(),
  cancelAfter: z.number().int().min(5).max(43200).optional(),
};

export const BLOCK_PARAMS = {
  "booking.slots": z.strictObject({
    table: Id.optional(),
    resource: z.string().max(200).optional(),
    service: z.string().max(80).optional(),
    durationField: Id.optional(),
    breaks: z.string().max(300).optional(),
    daysOff: z.string().max(1000).optional(),
    daysOffField: Id.optional(),
    waitlist: z.boolean().optional(),
    durationMinutes: Minutes.optional(),
    stepMinutes: Minutes.min(5).optional(),
    workDays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
    open: Hm.optional(),
    close: Hm.optional(),
    daysAhead: z.number().int().min(1).max(60).optional(),
    leadMinutes: z.number().int().min(0).optional(),
    utcOffset: z
      .string()
      .regex(/^[+-]\d{2}:\d{2}$/)
      .optional(),
    saveAs: Id.optional(),
    calendar: z.boolean().optional(),
    /** После записи кнопка «Добавить в календарь». */
    toCalendar: z.boolean().optional(),
    button: LocalText.optional(),
  }),
  "booking.mine": z.strictObject({}),
  "shop.cart": z.strictObject({
    table: Id.optional(),
    ordersTable: Id.optional(),
    /** Столбец «сколько завезли»: бот не продаст больше. */
    stock: Id.optional(),
    currency: z.enum(["KZT", "KGS", "UZS", "RUB", "USD"]).optional(),
    saveAs: Id.optional(),
    storefront: z.boolean().optional(),
    button: LocalText.optional(),
  }),
  "quiz.run": z.strictObject({
    questions: z
      .array(
        z.strictObject({
          text: LocalText,
          options: z
            .array(z.strictObject({ text: LocalText, score: z.number().optional() }))
            .min(2)
            .max(12),
        }),
      )
      .min(1)
      .max(50),
    results: z
      .array(
        z.strictObject({ min: z.number(), key: z.string().min(1), text: LocalText.optional() }),
      )
      .optional(),
    table: Id.optional(),
    saveAs: Id.optional(),
  }),
  "access.invite": z.strictObject({
    channel: Channel,
    product: z.string().max(60).optional(),
    text: LocalText.optional(),
    expireHours: z.number().positive().optional(),
    days: z.number().positive().optional(),
    onExpire: Id.optional(),
  }),
  "access.revoke": z.strictObject({ channel: Channel }),
  "pay.invoice": z.strictObject({
    ...invoice,
    description: LocalText.optional(),
    currency: z.enum(["XTR", "KZT", "KGS", "UZS", "RUB", "USD"]),
    // Касса из ACQUIRER_KEYS; любое другое имя (и пусто) — все подключённые.
    provider: z.string().max(40).optional(),
    monthly: z.boolean().optional(),
  }),
  "gift.issue": z.strictObject({
    amount: Amount.optional(),
    currency: z.enum(["KZT", "KGS", "UZS", "RUB", "USD"]).optional(),
    table: Id.optional(),
    days: z.number().int().min(1).max(3650).optional(),
    text: LocalText.optional(),
  }),
  "pay.terms": z.strictObject({
    amount: Amount,
    currency: z.enum(["KZT", "KGS", "UZS", "RUB", "USD", "XTR"]).optional(),
    discountPercent: z.number().min(0).max(100).optional(),
    discountFrom: z.number().min(0).optional(),
    delivery: z
      .array(
        z.strictObject({
          text: LocalText,
          price: z.number().min(0),
          freeFrom: z.number().min(0).optional(),
          ask: z.enum(["none", "address"]).optional(),
        }),
      )
      .max(8)
      .optional(),
    promo: Id.optional(),
    gifts: Id.optional(),
    tips: z.array(z.number().int().min(1).max(100)).max(5).optional(),
    prepay: z.number().int().min(0).max(100).optional(),
    saveAs: Id.optional(),
  }),
  "pay.transfer": z.strictObject({
    ...invoice,
    currency: z.enum(["KZT", "KGS", "UZS", "RUB", "USD"]).optional(),
    to: z.union([z.string().min(3).max(300), LocalText]),
    provider: z
      .string()
      .regex(/^[a-z0-9_]{1,20}$/)
      .optional(),
    text: LocalText.optional(),
  }),
  "invite.link": z.strictObject({
    table: Id.optional(),
    text: LocalText.optional(),
    share: LocalText.optional(),
    button: LocalText.optional(),
  }),
  "invite.credit": z.strictObject({
    table: Id.optional(),
    notify: LocalText.optional(),
  }),
  "table.show": z.strictObject({
    table: Id,
    columns: z.array(Id).min(1).max(4),
    headers: z.array(LocalText).max(4).optional(),
    where: z.record(Id, z.string().max(200)).optional(),
    mine: z.boolean().optional(),
    sort: Id.optional(),
    desc: z.boolean().optional(),
    limit: z.number().int().min(1).max(30).optional(),
    text: LocalText.optional(),
    empty: LocalText.optional(),
  }),
  "table.find": z.strictObject({
    table: Id,
    by: Id.optional(),
    value: z.string().max(200).optional(),
    mine: z.boolean().optional(),
    label: Id.optional(),
    text: LocalText.optional(),
    saveAs: Id,
  }),
  "table.change": z.strictObject({
    table: Id,
    row: Id,
    set: z.record(Id, z.string().max(1000)),
  }),
  "table.drop": z.strictObject({ table: Id, row: Id }),
  "web.send": z.strictObject({
    url: z
      .string()
      .max(500)
      .refine(
        (u) => /^‹[^›]+›$/.test(u) || safeWebhookUrl(u),
        "адрес сервиса: https и не внутренняя сеть",
      ),
    fields: z
      .array(z.strictObject({ name: z.string().min(1).max(60), value: z.string().max(1000) }))
      .max(30)
      .optional(),
    wait: z.boolean().optional(),
    /** Поля ответа, которые нужны дальше: {answer.price}. */
    returns: z.array(Id).max(10).optional(),
    saveAs: Id.optional(),
  }),
  "ai.answer": z.strictObject({
    text: LocalText.optional(),
    /** Что бот вправе отвечать: словами владельца. */
    facts: z.string().max(20_000).optional(),
    /** Таблицы владельца: цены, расписание, товары. */
    tables: z.array(Id).max(10).optional(),
  }),
  "channel.member": z
    .strictObject({
      channel: Channel,
      /** Ссылка для кнопки: у @канала она известна сама, у закрытого её даёт владелец. */
      link: z
        .string()
        .max(200)
        .regex(/^https:\/\/t\.me\//, "ссылка вида https://t.me/…")
        .optional(),
      text: LocalText.optional(),
    })
    .refine((p) => !p.channel.startsWith("-") || p.link, {
      path: ["link"],
      message: "Закрытому каналу нужна ссылка: по номеру клиент его не откроет",
    }),
  "access.approve": z.strictObject({ decline: z.boolean().optional() }),
  "ticket.issue": z.strictObject({
    table: Id.optional(),
    event: z.string().max(200).optional(),
    holder: z.string().max(120).optional(),
    text: LocalText.optional(),
    free: z.boolean().optional(),
  }),
  "seats.pick": z.strictObject({
    table: Id.optional(),
    label: Id.optional(),
    price: Id.optional(),
    group: Id.optional(),
    event: z.string().max(200).optional(),
    max: z.number().int().min(1).max(20).optional(),
    general: z.boolean().optional(),
    holdMinutes: z
      .number()
      .int()
      .min(5)
      .max(24 * 60)
      .optional(),
    onExpire: Id.optional(),
    text: LocalText.optional(),
    button: LocalText.optional(),
    saveAs: Id.optional(),
  }),
  "seats.confirm": z.strictObject({}),
  "seats.release": z.strictObject({ text: LocalText.optional() }),
} as const;

export type BlockName = keyof typeof BLOCK_PARAMS;
