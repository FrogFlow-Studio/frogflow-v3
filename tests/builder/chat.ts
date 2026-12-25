import {
  createEngine,
  type Block,
  type HandleResult,
  type Inbound,
  type OutMessage,
} from "@/core/builder/engine";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryOutbox, MemoryStore } from "./memory";

type WithoutChat<T> = T extends unknown ? Omit<T, "chatId"> : never;

export interface SimChatOptions {
  chatId?: string;
  languageCode?: string;
  userName?: string;
  blocks?: Record<string, Block>;
  store?: MemoryStore;
  now?: () => Date;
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
  function lastButtons() {
    for (let i = outbox.sent.length - 1; i >= 0; i--) {
      const m = outbox.sent[i]!;
      if (m.buttons?.length) return m.buttons;
    }
    return [];
  }

  return {
    store,
    outbox,
    engine,
    get lastResult() {
      return lastResult;
    },
    command: (command: string) => run(() => engine.handle({ kind: "command", command, ...base })),
    send: (text: string) => run(() => engine.handle({ kind: "text", text, ...base })),
    /** Нажимает кнопку по её тексту в последнем сообщении с кнопками. */
    press: (text: string) => {
      const button = lastButtons().find((b) => b.text === text);
      if (!button?.data) throw new Error(`Нет кнопки «${text}»`);
      return run(() => engine.handle({ kind: "callback", data: button.data!, ...base }));
    },
    /** Любое другое событие от этого клиента: контакт, место, файл, ответ в опросе. */
    event: (e: WithoutChat<Inbound>) => run(() => engine.handle({ ...e, ...base } as Inbound)),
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
