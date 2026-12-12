/**
 * Пуск воронки шлёт ту же карточку, что ход покупателя. Карточка собирается
 * раньше отметки «ушло»: если карточки нет, повтор того же события ещё может
 * её отправить. Ключ — полный номер воронки и номер события. Тот же номер
 * события второй карточки не шлёт. Комментарий этот путь не забирает.
 */

import { openCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { productStock, touchBuyer } from "../core/platform";
import { createOffer } from "../seller/offers";
import { deliverPlan, productCard, type CardChannel, type Delivery } from "./card";
import { claimFunnelSend, listFunnels, walkFunnel, type Funnel, type TriggerKind } from "./funnel";

export type FunnelStart = {
  /** false — подходящей воронки нет. */
  taken: boolean;
  /** Повтор: карточка уже заявлялась, вторую не шлём. */
  repeat: boolean;
  delivery: Delivery | null;
  offerId: string | null;
};

const KEY: Record<TriggerKind, string> = {
  start: "s",
  keyword: "k",
  button: "b",
  story: "y",
  broadcast: "c",
};

function word(value: string): string {
  return value.trim().toLocaleLowerCase();
}

/** Фраза длиннее — это вопрос, а не команда: слово воронки внутри неё не ищем. */
const KEYWORD_PHRASE_MAX = 6;

function tokens(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** Слова `run` идут подряд среди слов `said`. */
function containsRun(said: string[], run: string[]): boolean {
  if (!run.length || run.length > said.length) return false;
  for (let i = 0; i + run.length <= said.length; i++)
    if (run.every((t, j) => said[i + j] === t)) return true;
  return false;
}

export function matchFunnel(funnels: Funnel[], kind: TriggerKind, value: string): Funnel | null {
  if (kind === "start") return funnels.find((f) => f.triggerKind === "start") ?? null;
  if (kind === "keyword") {
    const w = word(value);
    const keyed = funnels.filter((f) => f.triggerKind === "keyword" && word(f.triggerValue));
    const exact = keyed.find((f) => word(f.triggerValue) === w);
    if (exact) return exact;
    // «хочу прайс» включает воронку «прайс» (разбор 15.3): слово воронки целиком
    // среди слов короткой фразы. Длинный вопрос воронку не перехватывает. Из
    // нескольких подходящих — самое длинное слово.
    const said = tokens(w);
    if (!said.length || said.length > KEYWORD_PHRASE_MAX) return null;
    const hits = keyed
      .filter((f) => containsRun(said, tokens(word(f.triggerValue))))
      .sort((a, b) => b.triggerValue.length - a.triggerValue.length);
    return hits[0] ?? null;
  }
  if (kind === "button")
    return funnels.find((f) => f.triggerKind === "button" && f.triggerValue === value) ?? null;
  if (kind === "story")
    return (
      funnels.find(
        (f) => f.triggerKind === "story" && (f.triggerValue === value || f.triggerValue === ""),
      ) ?? null
    );
  return (
    funnels.find(
      (f) => f.triggerKind === "broadcast" && (f.triggerValue === value || f.triggerValue === ""),
    ) ?? null
  );
}

/** Буква пуска, полный номер воронки и номер события. Тот же номер — одна отправка. */
export function funnelClaimKey(kind: TriggerKind, funnelId: string, eventId: string) {
  return `${KEY[kind]}:${funnelId}:${eventId}`;
}

/**
 * Шаг воронки не исполнить (карточка без товара, товар снят или не продаётся):
 * каталог вместо него не шлём, продавцу — дело с названием воронки (15.7).
 * Одно дело на воронку и чат, пока открыто.
 */
async function brokenStep(
  db: V4Db,
  input: { botId: string; channel: CardChannel; chatId: string },
  funnel: { id: string; name: string },
): Promise<void> {
  await openCase(db, {
    botId: input.botId,
    kind: "seller_request",
    dedupeKey: `fb:${funnel.id.slice(0, 8)}:${input.chatId.slice(0, 32)}`,
    by: "funnel",
    detail: {
      reason: "funnel_broken",
      funnel: funnel.name,
      channel: input.channel,
      ...(funnel.name ? { line: funnel.name } : {}),
    },
  });
}

async function shopCard(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    lang: string;
    messageId: string | null;
    productId: string;
  },
): Promise<{ delivery: Delivery; offerId: string | null } | null> {
  // Исходящая карточка (пауза, рассылка) не отметка входящего: окно 24 часа не продлеваем.
  const found = (
    await db.call("find_buyer", {
      p_bot_id: input.botId,
      p_channel: input.channel,
      p_external_id: input.chatId,
    })
  )[0]?.find_buyer;
  const buyerId =
    typeof found === "string" && found
      ? found
      : await touchBuyer(db, {
          botId: input.botId,
          channel: input.channel,
          externalId: input.chatId,
          language: input.lang,
        });
  const made = await createOffer(db, {
    botId: input.botId,
    buyerId,
    productIds: [input.productId],
    mode: "live",
    origin: "funnel",
  });
  if (!made.ok) return null;
  const item = made.offer.items[0];
  const stock = await productStock(db, input.botId, input.productId);
  return {
    offerId: made.offer.offerId,
    delivery: deliverPlan(
      input.channel,
      productCard({
        title: item?.title ?? "",
        totalMinor: made.offer.totalMinor,
        currency: made.offer.currency,
        offerId: made.offer.offerId,
        productId: input.productId,
        lang: input.lang,
        ...(stock ? { stock } : {}),
      }),
      input.messageId,
    ),
  };
}

/**
 * Пуск. Комментарий сюда не приходит: его ведут правила комментариев (6.5).
 * За краем 24 часов у Instagram и WhatsApp карточка не уходит и строка отправки не пишется.
 */
export async function startFunnel(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    triggerKind: TriggerKind;
    triggerValue?: string;
    windowOpen: boolean;
    lang?: string;
    messageId?: string | null;
    /** Номер события: update, сообщение, запуск рассылки. Без него — чат, и повтор молчит. */
    eventId?: string;
    /** Рассылка с экрана: ровно эта воронка, а не первая подходящая по слову. */
    funnelId?: string;
  },
): Promise<FunnelStart> {
  const none: FunnelStart = { taken: false, repeat: false, delivery: null, offerId: null };
  const value = input.triggerValue ?? "";
  const funnels = await listFunnels(db, input.botId);
  const funnel = input.funnelId
    ? (funnels.find((f) => f.id === input.funnelId && f.triggerKind === input.triggerKind) ?? null)
    : matchFunnel(funnels, input.triggerKind, value);
  const lang = input.lang ?? "ru";
  const messageId = input.messageId ?? null;
  // Воронки на /start нет — каталог рисует ход магазина (catalog в shopTurn): там
  // локальные названия, страница и отметка списка, по которой в Direct читается номер (9.1).
  if (!funnel) return none;
  const closed =
    (input.channel === "instagram" || input.channel === "whatsapp") && !input.windowOpen;
  const walk = walkFunnel(funnel.steps, 0);
  const eventId = input.eventId ?? input.chatId;
  const productId = walk.productId ?? (input.triggerKind === "story" ? value : "");
  // Шаг «дело продавцу» по пути к карточке: продавец узнаёт, покупатель идёт дальше (15.1).
  if (walk.cases > 0) {
    await openCase(db, {
      botId: input.botId,
      kind: "seller_request",
      dedupeKey: `fc:${funnel.id.slice(0, 8)}:${input.chatId.slice(0, 32)}`,
      by: "funnel",
      detail: { reason: "funnel_case", funnel: funnel.name, channel: input.channel },
    });
  }
  if (walk.broken > 0) await brokenStep(db, input, funnel);
  if (!productId) {
    // Карточки сейчас нет: пауза до первой карточки — задание; ответ сейчас — обычный ход магазина.
    if (!walk.next) return none;
    const claimed = await claimFunnelSend(db, {
      botId: input.botId,
      funnelId: funnel.id,
      externalRef: funnelClaimKey(input.triggerKind, funnel.id, eventId),
    });
    if (!claimed) return { taken: true, repeat: true, delivery: null, offerId: null };
    await enqueueNext(db, input, funnel.id, lang, eventId, walk.next);
    return { taken: true, repeat: false, delivery: null, offerId: null };
  }
  if (closed) {
    await openCase(db, {
      botId: input.botId,
      kind: "seller_request",
      dedupeKey: `win:${funnel.id.slice(0, 8)}:${input.chatId.slice(0, 32)}`,
      by: "funnel",
      detail: { reason: "window_closed", channel: input.channel },
    });
    return { taken: true, repeat: false, delivery: null, offerId: null };
  }
  const card = await shopCard(db, {
    botId: input.botId,
    channel: input.channel,
    chatId: input.chatId,
    lang,
    messageId,
    productId,
  });
  if (!card) {
    // Товар шага не продаётся: продавцу дело, покупателю — обычный ход магазина (15.7).
    await brokenStep(db, input, funnel);
    return none;
  }
  const claimed = await claimFunnelSend(db, {
    botId: input.botId,
    funnelId: funnel.id,
    externalRef: funnelClaimKey(input.triggerKind, funnel.id, eventId),
  });
  if (!claimed) return { taken: true, repeat: true, delivery: null, offerId: null };
  if (walk.next) await enqueueNext(db, input, funnel.id, lang, eventId, walk.next);
  return { taken: true, repeat: false, delivery: card.delivery, offerId: card.offerId };
}

/** Следующий шаг воронки — задание funnel_wait: через hours часов, с шага index. */
async function enqueueNext(
  db: V4Db,
  input: { botId: string; channel: CardChannel; chatId: string },
  funnelId: string,
  lang: string,
  eventId: string,
  next: { hours: number; index: number },
): Promise<void> {
  await db.call("enqueue_job", {
    p_kind: "funnel_wait",
    p_dedupe_key: `w:${funnelId}:${eventId}:${next.index}`,
    p_bot_id: input.botId,
    p_payload: {
      funnelId,
      chatId: input.chatId,
      channel: input.channel,
      lang,
      index: next.index,
      eventId,
    },
    p_run_at: new Date(Date.now() + next.hours * 3_600_000).toISOString(),
  });
}

export type WaitAddress = { conversationId: string | null; accountId: string | null };

export type ResumedWait =
  | { kind: "card"; delivery: Delivery; address: WaitAddress }
  | { kind: "window" }
  | { kind: "repeat" }
  | { kind: "none" };

/**
 * Карточка после паузы. Instagram и WhatsApp за краем 24 часов не пишем: дело
 * продавцу, отметки нет. Отметка ставится до отправки; повтор того же задания
 * получает «repeat» и не шлёт. Отправляет вызывающий — только при «card».
 */
export async function resumeWait(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    lang: string;
    /** Старое задание (до 15.1): готовый товар. Новое — шаг index. */
    productId?: string;
    index?: number;
    funnelId: string;
    eventId: string;
    now?: Date;
  },
): Promise<ResumedWait> {
  let productId = input.productId ?? "";
  let claimKey = `w:${input.funnelId}:${input.eventId}`;
  let next: { hours: number; index: number } | null = null;
  let named: { id: string; name: string } = { id: input.funnelId, name: "" };
  if (input.index != null) {
    const funnel = (await listFunnels(db, input.botId)).find((f) => f.id === input.funnelId);
    if (!funnel) return { kind: "none" };
    named = funnel;
    const walk = walkFunnel(funnel.steps, input.index);
    if (walk.cases > 0) {
      await openCase(db, {
        botId: input.botId,
        kind: "seller_request",
        dedupeKey: `fc:${funnel.id.slice(0, 8)}:${input.chatId.slice(0, 32)}`,
        by: "funnel",
        detail: { reason: "funnel_case", funnel: funnel.name, channel: input.channel },
      });
    }
    if (walk.broken > 0) await brokenStep(db, input, funnel);
    claimKey = `w:${input.funnelId}:${input.eventId}:${input.index}`;
    next = walk.next;
    productId = walk.productId ?? "";
    if (!productId) {
      if (
        next &&
        (await claimFunnelSend(db, {
          botId: input.botId,
          funnelId: input.funnelId,
          externalRef: claimKey,
        }))
      )
        await enqueueNext(db, input, input.funnelId, input.lang, input.eventId, next);
      return { kind: "none" };
    }
  }
  if (!productId) return { kind: "none" };
  const row = (
    await db.call("chat_address", {
      p_bot_id: input.botId,
      p_channel: input.channel,
      p_external_id: input.chatId,
      p_now: (input.now ?? new Date()).toISOString(),
    })
  )[0];
  const address: WaitAddress = {
    conversationId: (row?.conversation_id as string | null | undefined) ?? null,
    accountId: (row?.account_id as string | null | undefined) ?? null,
  };
  if (input.channel !== "telegram" && row?.window_open !== true) {
    await openCase(db, {
      botId: input.botId,
      kind: "seller_request",
      dedupeKey: `win:${input.funnelId.slice(0, 8)}:${input.chatId.slice(0, 32)}`,
      by: "funnel",
      detail: { reason: "window_closed", channel: input.channel },
    });
    return { kind: "window" };
  }
  const card = await shopCard(db, {
    botId: input.botId,
    channel: input.channel,
    chatId: input.chatId,
    lang: input.lang,
    messageId: null,
    productId,
  });
  if (!card) {
    await brokenStep(db, input, named);
    return { kind: "none" };
  }
  const claimed = await claimFunnelSend(db, {
    botId: input.botId,
    funnelId: input.funnelId,
    externalRef: claimKey,
  });
  if (!claimed) return { kind: "repeat" };
  if (next) await enqueueNext(db, input, input.funnelId, input.lang, input.eventId, next);
  return { kind: "card", delivery: card.delivery, address };
}
