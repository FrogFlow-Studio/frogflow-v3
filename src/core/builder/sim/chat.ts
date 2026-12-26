import {
  createEngine,
  type Block,
  type HandleResult,
  type Inbound,
  type OutMessage,
} from "../engine";
import type { BotSpec } from "../spec";
import { firstAppPick } from "./app-pick";
import { MemoryOutbox, MemoryStore } from "./memory";

type WithoutChat<T> = T extends unknown ? Omit<T, "chatId"> : never;

export interface SimChatOptions {
  chatId?: string;
  languageCode?: string;
  userName?: string;
  blocks?: Record<string, Block>;
  store?: MemoryStore;
  now?: () => Date;
  /** Адрес приложений бота внутри чата; в пробе — выдуманный. */
  appBase?: string;
  /** Имя бота для ссылок «позвать друга»; в пробе — выдуманное. */
  botUsername?: string;
  /** Часовой пояс владельца вида «+05:00». */
  utcOffset?: string;
  /** Случайная ветка: в пробе настоящая, в тесте заданная. */
  random?: () => number;
}

/**
 * Разговор с ботом без сети: пишет как пользователь Telegram, нажимает кнопки по тексту
 * и возвращает ответы бота. Таблицы бота заполняются начальными строками из спецификации.
 */
export function simChat(spec: BotSpec, opts: SimChatOptions = {}) {
  const seed = Object.fromEntries(Object.entries(spec.tables).map(([id, t]) => [id, t.rows ?? []]));
  const store = opts.store ?? new MemoryStore(seed);
  const outbox = new MemoryOutbox();
  const engine = createEngine({
    spec,
    store,
    outbox,
    ...(opts.blocks ? { blocks: opts.blocks } : {}),
    ...(opts.now ? { now: opts.now } : {}),
    appBase: opts.appBase ?? "https://app.test/app/sim",
    botUsername: opts.botUsername ?? "sim_bot",
    ...(opts.utcOffset ? { utcOffset: opts.utcOffset } : {}),
    ...(opts.random ? { random: opts.random } : {}),
    sleep: async () => {},
  });
  const chatId = opts.chatId ?? "1001";
  const base = {
    chatId,
    ...(opts.languageCode ? { languageCode: opts.languageCode } : {}),
    ...(opts.userName ? { userName: opts.userName } : {}),
  };
  let lastResult: HandleResult = { status: "ok", sent: 0, failed: 0 };

  async function run(fn: () => Promise<HandleResult>): Promise<OutMessage[]> {
    const before = outbox.sent.length;
    lastResult = await fn();
    return outbox.sent.slice(before);
  }

  /** Последнее сообщение бота с кнопками. */
  const lastButtons = () => [...outbox.sent].reverse().find((m) => m.buttons?.length);
  const pressIn = (msg: OutMessage | undefined, data: string) => {
    const id = msg && outbox.idOf(msg);
    const message = id ? { message: { id, media: !!(msg.media ?? msg.album) } } : {};
    return run(() => engine.handle({ kind: "callback", data, ...message, ...base }));
  };

  return {
    store,
    outbox,
    engine,
    get lastResult() {
      return lastResult;
    },
    command: (command: string, arg?: string) =>
      run(() => engine.handle({ kind: "command", command, ...(arg ? { arg } : {}), ...base })),
    send: (text: string) => run(() => engine.handle({ kind: "text", text, ...base })),
    /** Нажимает кнопку по её тексту в последнем сообщении с кнопками. */
    press: (text: string) => {
      const msg = lastButtons();
      const button = msg?.buttons!.find((b) => b.text === text);
      if (!button?.data) throw new Error(`Нет кнопки «${text}»`);
      return pressIn(msg, button.data);
    },
    /** Нажимает первую кнопку последнего сообщения с кнопками, которая ведёт в бота. */
    pressFirst: () => {
      const msg = lastButtons();
      const button = msg?.buttons!.find((b) => b.data);
      if (!button?.data) throw new Error("Нет ни одной кнопки");
      return pressIn(msg, button.data);
    },
    /** Нажатие продавца под записью о переводе; возвращает, что пришло клиенту. */
    owner: async (data: string) => {
      const before = outbox.sent.length;
      await engine.ownerAction(data, "test");
      return outbox.sent.slice(before);
    },
    /** Любое другое событие от этого клиента: контакт, место, файл, ответ в опросе. */
    /** Что гость выберет в приложении внутри чата, если взять первый доступный вариант. */
    appPick: () => firstAppPick(spec, store, chatId, opts.now ? opts.now() : new Date()),
    event: (e: WithoutChat<Inbound>) => run(() => engine.handle({ ...e, ...base } as Inbound)),
    /** Нажимает кнопку именно этого сообщения. */
    pressIn,
    pressData: (data: string) => run(() => engine.handle({ kind: "callback", data, ...base })),
    /** Подтверждённая оплата от эквайера (как её отдаст адаптер после проверки подписи). */
    pay: (p: {
      paymentId: string;
      amount: number;
      currency?: string;
      provider?: string;
      product?: string;
      invoiceId?: string;
    }) =>
      run(() =>
        engine.handle({
          kind: "payment",
          paymentId: p.paymentId,
          amount: p.amount,
          currency: p.currency ?? "KZT",
          provider: p.provider ?? "test",
          ...(p.product ? { product: p.product } : {}),
          ...(p.invoiceId ? { invoiceId: p.invoiceId } : {}),
          ...base,
        }),
      ),
    /** Запускает созревшие отложенные задачи и возвращает новые сообщения. */
    runJobs: async () => {
      const before = outbox.sent.length;
      await engine.runDueJobs();
      return outbox.sent.slice(before);
    },
  };
}

export type SimChat = ReturnType<typeof simChat>;
