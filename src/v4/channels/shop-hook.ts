/**
 * Ход карточки из вебхука. Магазин не на v4 сюда не попадает: это решает
 * маршрут. Память пишется условно на номер версии. Повтор того же события
 * вторую карточку не шлёт. Проигравшая запись карточку не шлёт.
 */

import {
  parseZernioMessage,
  type ZernioInteractiveMetadata,
  type ZernioWebhookMessagePayload,
} from "@/channels/zernio/message";
import type { Tenant } from "@/core/tenant/types";
import { openCase } from "../core/cases/cases";
import { claimInbound } from "../core/depth";
import { V4_SHOP_NOT_READY, type V4Db } from "../core/db";
import { touchBuyer } from "../core/platform";
import type { InstagramChannel } from "./channel";
import { onDirectMessage } from "./comments";
import { isPlusReply } from "./words";
import { afterEdit, type CardChannel, type CardLang, type Delivery } from "./card";
import { emptyDraft, type CheckoutShop } from "./checkout-card";
import {
  emptyMemory,
  keepAccepted,
  shopTurn,
  type PayLinker,
  type SaveProof,
  type SecondStep,
  type ShopMemory,
  type ShopReferral,
  type ShopAgent,
  type ShopTap,
} from "./shop-turn";

export type ShopEvent = {
  eventId: string;
  channel: CardChannel;
  chatId: string;
  tap: ShopTap;
  windowOpen?: boolean;
};

type TgUpdate = {
  update_id?: number;
  message?: {
    chat?: { id?: number | string };
    text?: string;
    voice?: unknown;
    video_note?: unknown;
    audio?: unknown;
    photo?: Array<{ file_id?: string }>;
  };
  callback_query?: {
    data?: string;
    message?: { chat?: { id?: number | string } };
  };
  message_reaction?: { chat?: { id?: number | string } };
  pre_checkout_query?: unknown;
  chat_member?: unknown;
};

/** Что о магазине знает схема v4: способы оплаты по странам, страна базовой валюты, физический товар. */
export type V4ShopFacts = {
  methods: { kind: string; country: string | null }[];
  home: string | null;
  physical: boolean;
};

/**
 * Способы оплаты, которые сейчас работают. Строка способа — в схеме v4, ключи
 * шлюза — в настройках магазина (v3). Шлюз выключили или не дописали ключи —
 * кнопки этого способа нет: иначе покупатель жмёт «Оплатить» и получает
 * «нажмите Человек» (разбор 36.1). Перевод ключей не требует. Сбой проверки —
 * способ скрыт, а не показан вслепую.
 */
export async function liveMethods(
  facts: V4ShopFacts,
  ready: (kind: string) => Promise<boolean>,
): Promise<V4ShopFacts> {
  const kinds = [...new Set(facts.methods.map((m) => m.kind).filter((k) => k !== "transfer"))];
  const ok = new Map<string, boolean>();
  await Promise.all(
    kinds.map(async (k) => {
      try {
        ok.set(k, await ready(k));
      } catch {
        ok.set(k, false);
      }
    }),
  );
  return {
    ...facts,
    methods: facts.methods.filter((m) => m.kind === "transfer" || ok.get(m.kind) === true),
  };
}

/** Что о выдаче магазина записано в его настройках (v3): виды получения, зоны, рабочие даты. */
export type HandoverFacts = {
  pickup: boolean;
  delivery: boolean;
  /** Цена зоны — в домашней валюте продавца (`zoneCurrency`), как в v3. */
  zones: { id: string; name: string; price?: number }[];
  zoneCurrency?: string;
  /** Бесплатная доставка от суммы (141): порог зоны, иначе общий, в валюте магазина v3. */
  freeFrom?: { currency: string; general: number; zones: Record<string, number> };
  /** Ближайшие рабочие даты, по возрастанию. */
  dates: string[];
  today: string;
  /** Часовой пояс магазина: даты уроков и «откроется» в его днях. */
  timezone?: string;
};

export async function v4ShopFacts(db: V4Db, botId: string): Promise<V4ShopFacts> {
  const rows = await db.call("shop_checkout", { p_bot_id: botId });
  const raw = (rows[0]?.shop_checkout ?? {}) as {
    ready?: unknown;
    methods?: { kind?: unknown; country?: unknown }[];
    home?: unknown;
    physical?: unknown;
  };
  // Строки магазина в v4 нет: до первой записи покупателя — «не подключена» (097, 4.9).
  if (raw.ready === false) throw new Error(V4_SHOP_NOT_READY);
  return {
    methods: (raw.methods ?? [])
      .filter((m) => typeof m.kind === "string")
      .map((m) => ({
        kind: String(m.kind),
        country: typeof m.country === "string" ? m.country : null,
      })),
    home: typeof raw.home === "string" ? raw.home : null,
    physical: raw.physical === true,
  };
}

const CARD_WORD: Record<CardLang, string> = {
  ru: "Картой",
  kk: "Картамен",
  en: "Card",
  uz: "Karta bilan",
};

const PAY_LABEL: Record<string, Record<CardLang, string>> = {
  transfer: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" },
  stripe: {
    ru: `${CARD_WORD.ru} · Stripe`,
    kk: `${CARD_WORD.kk} · Stripe`,
    en: `${CARD_WORD.en} · Stripe`,
    uz: `${CARD_WORD.uz} · Stripe`,
  },
  nowpayments: { ru: "Криптовалюта", kk: "Криптовалюта", en: "Crypto", uz: "Kriptovalyuta" },
  stars: {
    ru: "Звёзды Telegram",
    kk: "Telegram жұлдыздары",
    en: "Telegram Stars",
    uz: "Telegram yulduzlari",
  },
  apipay: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" },
  kaspi: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" },
  online: {
    ru: "Оплатить онлайн",
    kk: "Онлайн төлеу",
    en: "Pay online",
    uz: "Onlayn to'lash",
  },
  prodamus: {
    ru: `${CARD_WORD.ru} · Prodamus`,
    kk: `${CARD_WORD.kk} · Prodamus`,
    en: `${CARD_WORD.en} · Prodamus`,
    uz: `${CARD_WORD.uz} · Prodamus`,
  },
  robokassa: {
    ru: `${CARD_WORD.ru} · Robokassa`,
    kk: `${CARD_WORD.kk} · Robokassa`,
    en: `${CARD_WORD.en} · Robokassa`,
    uz: `${CARD_WORD.uz} · Robokassa`,
  },
};

function countryLabel(code: string): Record<CardLang, string> {
  const name = (lang: CardLang) => {
    try {
      return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
    } catch {
      return code;
    }
  };
  return { ru: name("ru"), kk: name("kk"), en: name("en"), uz: name("uz") };
}

/**
 * Онлайн-шлюзы: ссылка на оплату открывается в браузере. Два и больше в стране
 * покупателя — на шаге оплаты одна кнопка «Оплатить онлайн», шлюз выбирают на
 * странице оплаты (116, разбор 12.9). Перевод и звёзды Telegram — свои кнопки.
 */
export const ONLINE_KINDS = ["prodamus", "apipay", "kaspi", "robokassa", "stripe", "nowpayments"];

/** Способы страны: онлайн-шлюзов два и больше — вместо них один «online» на их месте. */
export function onePayPage(kinds: string[]): string[] {
  const online = kinds.filter((k) => ONLINE_KINDS.includes(k));
  if (online.length < 2) return kinds;
  const at = kinds.findIndex((k) => ONLINE_KINDS.includes(k));
  const rest = kinds.filter((k) => !ONLINE_KINDS.includes(k));
  return [...rest.slice(0, at), "online", ...rest.slice(at)];
}

export function payLabel(kind: string): Record<CardLang, string> {
  return PAY_LABEL[kind] ?? { ru: kind, kk: kind, en: kind, uz: kind };
}

/**
 * Магазин карточки из его настроек. Страны — где у магазина есть способ оплаты;
 * способ без страны (не перевод) открыт для всех стран, тогда в списке и страна
 * базовой валюты. Способы на шаге оплаты — только для выбранной страны.
 * Физический товар — шаг получения: только включённые виды, зоны и рабочие даты магазина.
 * «Вещь» — один признак: `physical` у товаров магазина (разбор 3.5). Ниша цветов
 * добавляет только свои шаги (срочность, время, открытка), а не признак вещи.
 */
export function buttonShop(
  tenant: Pick<Tenant, "vertical"> & Partial<Pick<Tenant, "modules">>,
  v4: V4ShopFacts,
  handover: HandoverFacts,
): CheckoutShop {
  const flowers = tenant.vertical === "flowers";
  const anywhere = [
    ...new Set(v4.methods.filter((m) => !m.country && m.kind !== "transfer").map((m) => m.kind)),
  ];
  const countries = [
    ...new Set(v4.methods.map((m) => m.country).filter((c): c is string => Boolean(c))),
  ];
  if (anywhere.length && v4.home && !countries.includes(v4.home)) countries.unshift(v4.home);
  const payFor: Record<string, string[]> = {};
  for (const c of countries) {
    payFor[c] = onePayPage([
      ...new Set([...v4.methods.filter((m) => m.country === c).map((m) => m.kind), ...anywhere]),
    ]);
  }
  const kinds = [...new Set(Object.values(payFor).flat())];
  const handoverKinds: ("pickup" | "delivery")[] = [];
  if (handover.pickup) handoverKinds.push("pickup");
  if (handover.delivery) handoverKinds.push("delivery");
  return {
    physical: v4.physical,
    flowers,
    countries: countries.map((id) => ({ id, label: countryLabel(id) })),
    payMethods: kinds.map((id) => ({ id, label: payLabel(id) })),
    payFor,
    handover: handoverKinds,
    zones: handover.zones.map((z) => ({
      id: z.id,
      label: { ru: z.name, kk: z.name, en: z.name, uz: z.name },
      ...(z.price && z.price > 0 && handover.zoneCurrency
        ? { feeMinor: Math.round(z.price * 100), currency: handover.zoneCurrency }
        : {}),
      ...freeOf(handover, z.id),
    })),
    dates: handover.dates,
    minDate: handover.today,
    ...(handover.timezone ? { timezone: handover.timezone } : {}),
    ...(tenant.modules ? { modules: tenant.modules } : {}),
  };
}

/**
 * Плата и порог бесплатной доставки зоны для `set_fulfillment` (119, 141): цена в
 * домашней валюте продавца, в валюту заказа её переводит база. Та же, что на кнопке
 * зоны в чате (buttonShop), — для заказа с сайта.
 */
export function zoneMoney(
  handover: HandoverFacts,
  zoneId: string | null,
): {
  feeMinor: number;
  currency: string | null;
  freeFromMinor: number | null;
  freeCurrency: string | null;
} {
  const z = zoneId ? handover.zones.find((x) => x.id === zoneId) : undefined;
  const paid = Boolean(z?.price && z.price > 0 && handover.zoneCurrency);
  const free = z ? freeOf(handover, z.id) : {};
  return {
    feeMinor: paid ? Math.round(z!.price! * 100) : 0,
    currency: paid ? handover.zoneCurrency! : null,
    freeFromMinor: free.freeFromMinor ?? null,
    freeCurrency: free.freeCurrency ?? null,
  };
}

/** Порог бесплатной доставки зоны в копейках: свой у зоны, иначе общий; 0 — нет. */
function freeOf(
  handover: HandoverFacts,
  zoneId: string,
): { freeFromMinor?: number; freeCurrency?: string } {
  const f = handover.freeFrom;
  if (!f) return {};
  const units = f.zones[zoneId.toLowerCase()] ?? f.general;
  return units > 0 ? { freeFromMinor: Math.round(units * 100), freeCurrency: f.currency } : {};
}

export function telegramShopEvent(update: TgUpdate, photo?: Uint8Array): ShopEvent | null {
  if (update.update_id == null || update.pre_checkout_query || update.chat_member) return null;
  if (update.message && "successful_payment" in update.message) return null;
  const eventId = String(update.update_id);
  const reactionChat = update.message_reaction?.chat?.id;
  if (reactionChat != null && !update.message && !update.callback_query) {
    return {
      eventId,
      channel: "telegram",
      chatId: String(reactionChat),
      tap: { kind: "reaction" },
    };
  }
  const data = update.callback_query?.data;
  const chatId = update.callback_query?.message?.chat?.id ?? update.message?.chat?.id;
  if (chatId == null) return null;
  const chat = String(chatId);
  if (data) return { eventId, channel: "telegram", chatId: chat, tap: { kind: "button", data } };
  const message = update.message;
  if (!message) return null;
  if (message.voice || message.video_note || message.audio)
    return { eventId, channel: "telegram", chatId: chat, tap: { kind: "voice" } };
  if (message.photo)
    return {
      eventId,
      channel: "telegram",
      chatId: chat,
      tap: { kind: "photo", bytes: photo ?? new Uint8Array() },
    };
  const text = message.text?.trim();
  if (!text) return null;
  if (text === "/start" || text.startsWith("/start "))
    return { eventId, channel: "telegram", chatId: chat, tap: startTap(text) };
  return { eventId, channel: "telegram", chatId: chat, tap: { kind: "text", text } };
}

type ZernioAttachment = { url?: string; type?: string; mimeType?: string };

/** Вложение Zernio: голосовое или картинка (возможный чек). Ссылка — для загрузки после отметки. */
export function zernioAttachment(
  list: ZernioAttachment[] | null | undefined,
): { kind: "voice" } | { kind: "photo"; url: string } | null {
  const items = list ?? [];
  const type = (a: ZernioAttachment) => a.type?.trim().toLowerCase() ?? "";
  const mime = (a: ZernioAttachment) => a.mimeType?.trim().toLowerCase() ?? "";
  if (items.some((a) => ["audio", "voice"].includes(type(a)) || mime(a).startsWith("audio/")))
    return { kind: "voice" };
  const image = items.find(
    (a) => a.url && (["image", "photo", "file"].includes(type(a)) || mime(a).startsWith("image/")),
  );
  return image?.url ? { kind: "photo", url: image.url } : null;
}

type ZernioShopPayload = {
  id?: string;
  event?: string;
  conversation?: { participantId?: string };
  message?: {
    platform?: string;
    text?: string | null;
    direction?: string;
    sentVia?: string | null;
    automationId?: string | null;
    workflowId?: string | null;
    sequenceId?: string | null;
    broadcastId?: string | null;
    executionId?: string | null;
    sender?: { id?: string };
    metadata?: ZernioTapMetadata;
    attachments?: ZernioAttachment[] | null;
  };
  /** Настоящее место нажатия у Zernio — корень события (как в v3). */
  metadata?: ZernioTapMetadata;
};

type ZernioTapMetadata = ZernioInteractiveMetadata & { storyProductId?: string };

/**
 * Исходящее сообщение в переписке Zernio. Это не покупатель: ни отвечать на
 * него, ни заводить по нему покупателя нельзя (раньше v4 принимал его за
 * реплику покупателя с id отправителя-магазина).
 */
export function zernioOutgoing(payload: ZernioShopPayload): boolean {
  return payload.message?.direction === "outgoing";
}

/**
 * Продавец ответил покупателю руками (приложение Instagram/WhatsApp или инбокс
 * Zernio): `sentVia` пришёл и равен null или «human», сценарий Zernio не
 * отправлял. Наши ответы идут через API (sentVia «api») — их здесь нет. Поля
 * нет вовсе — не знаем, считаем не человеком (бот не замолчит от своих же слов).
 * Покупатель — participantId переписки.
 */
export function zernioSellerEvent(payload: ZernioShopPayload): ShopEvent | null {
  const m = payload.message;
  if (!m || m.direction !== "outgoing") return null;
  if (m.sentVia === undefined || (m.sentVia !== null && m.sentVia !== "human")) return null;
  if (m.automationId || m.workflowId || m.sequenceId || m.broadcastId || m.executionId) return null;
  const channel = m.platform === "whatsapp" || m.platform === "instagram" ? m.platform : null;
  const chatId = payload.conversation?.participantId;
  const text = m.text?.trim() ?? "";
  if (!channel || !chatId || !payload.id || !text) return null;
  return { eventId: payload.id, channel, chatId, tap: { kind: "seller" } };
}

/**
 * Сообщение автоматизации Zernio в Direct (comment-to-DM шлёт Zernio, решение
 * Якова 06.12). v4 только запоминает правило: «+» покупателя — его вторая ступень.
 */
export function zernioAutomationEvent(payload: ZernioShopPayload): ShopEvent | null {
  const m = payload.message;
  if (!m || m.direction !== "outgoing" || m.platform !== "instagram") return null;
  const automationId = typeof m.automationId === "string" ? m.automationId.trim() : "";
  const chatId = payload.conversation?.participantId;
  if (!automationId || automationId.length > 64 || !chatId || !payload.id) return null;
  return {
    eventId: payload.id,
    channel: "instagram",
    chatId,
    tap: { kind: "automation", automationId },
  };
}

/**
 * Кнопки правил Zernio сделаны под v3: `BUY:<товар>`, `PROD:<товар>`,
 * `product:<товар>`, `CATALOG`. В v4 это «купить», «открыть товар» и
 * «каталог» (перенос сохраняет id товаров) — иначе нажатие в Direct уходило
 * бы в пустоту после переезда.
 */
export function legacyPayload(payload: string): string {
  const p = payload.trim();
  const buy = /^BUY:([0-9a-f-]{36})$/i.exec(p);
  if (buy) return `v4buy:${buy[1]!.toLowerCase()}`;
  const open = /^(?:PROD|product):([0-9a-f-]{36})$/i.exec(p);
  if (open) return `open:${open[1]!.toLowerCase()}`;
  if (p === "CATALOG" || p === "/start") return "cart";
  // Быстрые вопросы Instagram (core/instagram/ice-breakers): каталог, продавец; «Мои
  // заказы» и «Как оплатить» — текущий заказ с шагом оплаты (своего списка заказов у
  // покупателя в Direct v4 нет).
  if (p === "IB:catalog") return "catalog";
  if (p === "IB:contact") return "human";
  // «Мои заказы» (150): список своих заказов; «Как оплатить» — тот же список, в нём кнопка заказа.
  if (p === "IB:orders" || p === "IB:pay") return "myorders";
  return payload;
}

/**
 * Нажатая кнопка в Direct или WhatsApp — тем же разбором, что v3
 * (`channels/zernio/message.ts`): настоящее место нажатия — корень события
 * (`metadata`), `message.metadata` — запасное; строка списка и кнопка WhatsApp —
 * `interactiveId`; служебный «0» — не нажатие. Раньше v4 читал только
 * `message.metadata`, и нажатие на карточке v4 становилось словами (разбор v4, 34.4).
 */
export function zernioTap(payload: ZernioShopPayload): string {
  const parsed = parseZernioMessage({
    ...(payload as ZernioWebhookMessagePayload),
    event: payload.event ?? "message.received",
  }).postbackPayload;
  if (parsed?.trim()) return parsed.trim();
  // Кнопка шаблона WhatsApp без подписи: v3 считает нажатием только свой вид
  // («CATALOG», «PROD:…»), а данные кнопок v4 — строчные (`open:…`, `pay:…`).
  // Своё не равное подписи значение — нажатие.
  const template = (
    payload.metadata?.buttonPayload ??
    payload.message?.metadata?.buttonPayload ??
    ""
  ).trim();
  const text = payload.message?.text?.trim() ?? "";
  return template && template !== "0" && template !== text ? template : "";
}

export function zernioShopEvent(payload: ZernioShopPayload): ShopEvent | null {
  if (payload.event === "comment.received") return null;
  if (zernioOutgoing(payload)) return zernioAutomationEvent(payload) ?? zernioSellerEvent(payload);
  const platform = payload.message?.platform;
  const channel = platform === "whatsapp" || platform === "instagram" ? platform : null;
  const chatId = payload.message?.sender?.id;
  const eventId = payload.id;
  if (!channel || !chatId || !eventId) return null;
  const story = payload.metadata?.storyProductId ?? payload.message?.metadata?.storyProductId;
  if (story) return { eventId, channel, chatId, tap: { kind: "story", productId: story } };
  const button = zernioTap(payload);
  if (button)
    return { eventId, channel, chatId, tap: { kind: "button", data: legacyPayload(button) } };
  const text = payload.message?.text?.trim() ?? "";
  if (text === "/start" || text.startsWith("/start "))
    return { eventId, channel, chatId, tap: startTap(text) };
  // Голосовое и фото в Direct/WhatsApp приходят вложением без текста: раньше они
  // становились «реакцией» и тонули — чек из Instagram не доходил до заказа (экзамен 02.12).
  const att = zernioAttachment(payload.message?.attachments);
  if (att?.kind === "voice") return { eventId, channel, chatId, tap: { kind: "voice" } };
  if (att?.kind === "photo")
    return { eventId, channel, chatId, tap: { kind: "photo", bytes: new Uint8Array() } };
  if (!text) return { eventId, channel, chatId, tap: { kind: "reaction" } };
  return { eventId, channel, chatId, tap: { kind: "text", text } };
}

/**
 * /start с меткой: `src_весна`, `ref_<telegram id>`, `p_<товар>` и прочее, что
 * Telegram пропускает в start (латиница, цифры, `_`, `-`, до 64 знаков). Чужие
 * знаки и длинное — без метки, как голый /start.
 */
export function startTap(text: string): Extract<ShopTap, { kind: "start" }> {
  const payload = text.slice("/start".length).trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(payload) ? { kind: "start", payload } : { kind: "start" };
}

export function memoryOf(raw: unknown): ShopMemory {
  const blank = emptyMemory();
  if (!raw || typeof raw !== "object") return blank;
  const row = raw as Partial<ShopMemory>;
  const draft = row.draft;
  return {
    messageId: typeof row.messageId === "string" ? row.messageId : null,
    page: typeof row.page === "number" && row.page >= 0 ? row.page : 0,
    draft: draft && typeof draft === "object" ? { ...emptyDraft(), ...draft } : emptyDraft(),
    offerId: typeof row.offerId === "string" ? row.offerId : null,
    orderId: typeof row.orderId === "string" ? row.orderId : null,
    buyerId: typeof row.buyerId === "string" ? row.buyerId : null,
    handoff: row.handoff === true,
    ...(row.askReceipt === true ? { askReceipt: true } : {}),
    ...(row.askPromo === true ? { askPromo: true } : {}),
    ...(typeof row.nonTextAt === "number" ? { nonTextAt: row.nonTextAt } : {}),
    ...(typeof row.blockedAt === "number" ? { blockedAt: row.blockedAt } : {}),
    ...(choicesOf(row.choices) ? { choices: choicesOf(row.choices)! } : {}),
    ...(automationOf(row.automation) ? { automation: automationOf(row.automation)! } : {}),
    ...(typeof row.sellerAt === "number" ? { sellerAt: row.sellerAt } : {}),
    ...(typeof row.listedAt === "number" ? { listedAt: row.listedAt } : {}),
    ...(row.listHinted === true ? { listHinted: true } : {}),
    ...(Array.isArray(row.found) &&
    row.found.length <= 20 &&
    row.found.every((x) => typeof x === "string" && x.length <= 40)
      ? { found: row.found }
      : {}),
    ...(Array.isArray(row.variants) &&
    row.variants.length <= 20 &&
    row.variants.every((x) => typeof x === "string" && x.length <= 40)
      ? { variants: row.variants as string[] }
      : {}),
    ...(typeof row.ownedKey === "string" && row.ownedKey.length <= 200
      ? { ownedKey: row.ownedKey }
      : {}),
    ...(row.asBuyer === true ? { asBuyer: true as const } : {}),
    ...(typeof row.bdayAt === "number" ? { bdayAt: row.bdayAt } : {}),
    ...(typeof row.circleShown === "string" && row.circleShown.length <= 40
      ? { circleShown: row.circleShown }
      : {}),
    ...(quizOfMemory(row.quiz) ? { quiz: quizOfMemory(row.quiz)! } : {}),
    ...(catOfMemory(row.cat) ? { cat: catOfMemory(row.cat)! } : {}),
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Раздел каталога из памяти (153): id раздела или верх, и «Другие товары». */
function catOfMemory(v: unknown): ShopMemory["cat"] | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { id?: unknown; rest?: unknown };
  if (o.id !== null && !(typeof o.id === "string" && UUID_RE.test(o.id))) return null;
  return { id: o.id, ...(o.rest === true ? { rest: true as const } : {}) };
}

/** Шаг квиза из памяти (126): номер вопроса 0–4 и теги (до 60 строк по 40 знаков). */
function quizOfMemory(v: unknown): ShopMemory["quiz"] | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { q?: unknown; tags?: unknown };
  if (typeof o.q !== "number" || !Number.isInteger(o.q) || o.q < 0 || o.q > 4) return null;
  if (
    !Array.isArray(o.tags) ||
    o.tags.length > 60 ||
    !o.tags.every((t) => typeof t === "string" && t.length <= 40)
  )
    return null;
  return { q: o.q, tags: o.tags as string[] };
}

/** Чат продавца в режиме покупателя (/buyer, 4.13)? Только чтение памяти. */
export async function buyerMode(db: V4Db, botId: string, chatId: string): Promise<boolean> {
  const { memory } = await loadMemory(db, { botId, channel: "telegram", chatId });
  return memory.asBuyer === true;
}

/**
 * Включить или выключить режим покупателя в чате продавца. Запись с условием на
 * rev: проигравшая гонку повторяется от свежей памяти (до LOST_RETRIES раз).
 */
export async function setBuyerMode(
  db: V4Db,
  botId: string,
  chatId: string,
  on: boolean,
): Promise<boolean> {
  for (let i = 0; i < LOST_RETRIES; i += 1) {
    const { memory, rev } = await loadMemory(db, { botId, channel: "telegram", chatId });
    const next: ShopMemory = { ...memory };
    if (on) next.asBuyer = true;
    else delete next.asBuyer;
    const saved = await saveMemory(db, { botId, channel: "telegram", chatId, memory: next, rev });
    if (saved.state === "saved") return true;
    // Продавец ещё ни разу не был покупателем: строки разговора нет — заводим.
    if (saved.state === "missing") {
      if (!on) return true;
      await touchBuyer(db, { botId, channel: "telegram", externalId: chatId });
    }
  }
  return false;
}

type SaveState = "saved" | "lost" | "missing";

/** Сколько раз ход повторяется от свежей памяти, если запись проиграла гонку. */
const LOST_RETRIES = 3;

async function loadMemory(
  db: V4Db,
  input: { botId: string; channel: CardChannel; chatId: string },
): Promise<{ memory: ShopMemory; rev: number }> {
  const rows = await db.call("load_shop_memory", {
    p_bot_id: input.botId,
    p_channel: input.channel,
    p_external_id: input.chatId,
  });
  const row = rows[0];
  if (!row) return { memory: emptyMemory(), rev: 0 };
  return { memory: memoryOf(row.memory), rev: Number(row.rev ?? 0) };
}

async function saveMemory(
  db: V4Db,
  input: { botId: string; channel: CardChannel; chatId: string; memory: ShopMemory; rev: number },
): Promise<{ rev: number; state: SaveState }> {
  const rows = await db.call("save_shop_memory", {
    p_bot_id: input.botId,
    p_channel: input.channel,
    p_external_id: input.chatId,
    p_memory: input.memory,
    p_rev: input.rev,
  });
  const state = rows[0]?.state;
  if (state !== "saved" && state !== "lost" && state !== "missing")
    return { rev: input.rev, state: "lost" };
  return { rev: Number(rows[0]?.rev ?? input.rev), state };
}

export type CardPost = {
  chatId: string;
  text: string;
  buttons: { label: string; data: string; webAppUrl?: string; url?: string }[];
  photoUrl?: string;
  editMessageId?: string;
  /** Кружок товара (139): шлётся отдельным сообщением, только если карточка ушла. */
  videoNote?: import("./card").CardVideoNote;
};

export type CardPoster = (
  message: CardPost,
) => Promise<{ outcome: "sent" | "failed" | "unknown"; messageId: string | null }>;

/**
 * Одна отправка. Правку отвергли — новое сообщение один раз.
 * Обрыв и «неизвестно» вторым сообщением не закрываем.
 */
export async function postCard(
  delivery: Delivery,
  chatId: string,
  post: CardPoster,
): Promise<{ outcome: "sent" | "failed" | "unknown"; messageId: string | null }> {
  const card = delivery.card;
  const body: CardPost = {
    chatId,
    text: card.text,
    buttons: card.buttons,
    ...(card.photoUrl ? { photoUrl: card.photoUrl } : {}),
    ...(card.videoNote ? { videoNote: card.videoNote } : {}),
  };
  if (delivery.op === "edit") {
    const edited = await post({ ...body, editMessageId: delivery.messageId });
    if (afterEdit(edited.outcome) === "keep") return edited;
    return post(body);
  }
  return post(body);
}

export async function runShopHook(
  db: V4Db,
  input: {
    botId: string;
    event: ShopEvent;
    shop: CheckoutShop;
    shopBase?: string;
    appUrl?: string;
    send?: CardPoster;
    /** Переписка Zernio (Instagram, WhatsApp): по ней крон потом пишет покупателю. */
    conversation?: { conversationId: string | null; accountId: string | null };
    /** Ссылка шлюза на оплату по нажатию «Оплатить». */
    payLink?: PayLinker;
    /** Instagram: вторая ступень после комментария (карточка с кнопкой после ответа «+»). */
    direct?: InstagramChannel;
    /** Instagram: вторая ступень правила Zernio по «+» (текст и кнопки из меты правила). */
    secondStep?: SecondStep;
    /** Фото покупателя (чек): качается только после отметки события, повтор не качает. */
    loadPhoto?: () => Promise<Uint8Array | undefined>;
    /** Куда положить байты чека. Без этого в базе остаётся путь, файла в бакете нет. */
    saveProof?: SaveProof;
    /** «Пригласи друга» (095): имя бота и процент продавца. */
    referral?: ShopReferral;
    /**
     * ИИ-продавец на неразобранные слова (20.4). Диспетчер пока не передаёт:
     * модель на стоянке до решения о включении ИИ.
     */
    agent?: Omit<ShopAgent, "externalId" | "result">;
  },
): Promise<{ sent: boolean; duplicate: boolean; lost: boolean; memory: ShopMemory }> {
  let { event } = input;
  const claimed = await claimInbound(db, {
    botId: input.botId,
    channel: `card:${event.channel}`,
    externalId: event.eventId,
  });
  if (!claimed) {
    const kept = await loadMemory(db, {
      botId: input.botId,
      channel: event.channel,
      chatId: event.chatId,
    });
    return { sent: false, duplicate: true, lost: false, memory: kept.memory };
  }
  try {
    if (event.tap.kind === "photo" && event.tap.bytes.length === 0 && input.loadPhoto)
      event = {
        ...event,
        tap: { kind: "photo", bytes: (await input.loadPhoto()) ?? new Uint8Array() },
      };
    // Строка канала до памяти: первое слово в Instagram или WhatsApp приходит без /start,
    // и без строки память (страница, номер сообщения) не сохранилась бы.
    // Входящее двигает окно 24 часа. Исходящее (продавец, автоматизация) строку
    // заводит, но окно не открывает: иначе своё сообщение продлевало бы сутки.
    const outgoing = event.tap.kind === "seller" || event.tap.kind === "automation";
    const buyerId = outgoing
      ? String(
          (
            await db.call("ensure_buyer_channel", {
              p_bot_id: input.botId,
              p_channel: event.channel,
              p_external_id: event.chatId,
            })
          )[0]?.ensure_buyer_channel,
        )
      : await touchBuyer(db, {
          botId: input.botId,
          channel: event.channel,
          externalId: event.chatId,
        });
    if (input.conversation && (input.conversation.conversationId || input.conversation.accountId))
      await db.call("remember_conversation", {
        p_bot_id: input.botId,
        p_channel: event.channel,
        p_external_id: event.chatId,
        p_conversation_id: input.conversation.conversationId ?? "",
        p_account_id: input.conversation.accountId ?? "",
      });
    // Две ступени в Direct: первый ответ покупателя после сообщения по комментарию
    // получает карточку с кнопкой (один раз, решает claim_card). Остальное — магазин.
    const conversationId = input.conversation?.conversationId;
    if (
      event.channel === "instagram" &&
      event.tap.kind === "text" &&
      isPlusReply(event.tap.text) &&
      input.direct &&
      conversationId
    ) {
      const lang = (
        await db.call("buyer_language", {
          p_bot_id: input.botId,
          p_channel: event.channel,
          p_external_id: event.chatId,
        })
      )[0]?.buyer_language;
      const card = await onDirectMessage(db, input.direct, {
        botId: input.botId,
        buyerId,
        conversationId,
        ...(typeof lang === "string" && lang ? { lang } : {}),
      });
      // Карточку по комментарию не послали (варианты, товар снят): «+» открывает
      // этот товар в обычном ходе, а не теряется (6.3).
      if (!card.handled && card.productId)
        event = { ...event, tap: { kind: "button", data: `open:${card.productId}` } };
      if (card.handled) {
        const kept = await loadMemory(db, {
          botId: input.botId,
          channel: event.channel,
          chatId: event.chatId,
        });
        return {
          sent: card.outcome !== "failed",
          duplicate: false,
          lost: false,
          memory: kept.memory,
        };
      }
    }
    // Память пишется условием на rev. Проигравшая запись (второе нажатие в ту же
    // секунду) раньше молча ничего не слала. Теперь ход перечитывает память и
    // повторяется от свежего экрана: каждое нажатие получает ответ (8.11).
    let loaded: { memory: ShopMemory; rev: number };
    let before: ShopMemory;
    let turn: Awaited<ReturnType<typeof shopTurn>>;
    let saved: { rev: number; state: SaveState };
    let attempt = 0;
    // Один объект на все повторы хода: ответ модели берётся из него, а не заново.
    const agent: ShopAgent | undefined = input.agent
      ? { ...input.agent, externalId: event.eventId }
      : undefined;
    for (;;) {
      loaded = await loadMemory(db, {
        botId: input.botId,
        channel: event.channel,
        chatId: event.chatId,
      });
      before = structuredClone(loaded.memory);
      turn = await shopTurn(db, {
        botId: input.botId,
        channel: event.channel,
        chatId: event.chatId,
        shop: input.shop,
        memory: loaded.memory,
        tap: event.tap,
        windowOpen: event.windowOpen,
        eventId: event.eventId,
        ...(input.shopBase ? { shopBase: input.shopBase } : {}),
        ...(input.appUrl ? { appUrl: input.appUrl } : {}),
        ...(input.payLink ? { payLink: input.payLink } : {}),
        ...(input.secondStep ? { secondStep: input.secondStep } : {}),
        ...(input.saveProof ? { saveProof: input.saveProof } : {}),
        ...(input.referral ? { referral: input.referral } : {}),
        ...(agent ? { agent } : {}),
      });
      saved = await saveMemory(db, {
        botId: input.botId,
        channel: event.channel,
        chatId: event.chatId,
        memory: turn.memory,
        rev: loaded.rev,
      });
      attempt += 1;
      if (saved.state !== "lost" || attempt >= LOST_RETRIES) break;
    }
    const card = !turn.silent && turn.delivery ? turn.delivery : null;
    // «missing» после touch_buyer быть не должно; если строки всё же нет, память не легла —
    // карточку не шлём, как и проигравшая запись.
    // Ответ есть, а отправить некуда (у Zernio нет conversationId или аккаунта):
    // раньше ход молча писал память. Теперь продавцу дело — написать покупателю самому.
    if (saved.state === "saved" && card && !input.send) {
      const opened = await openCase(db, {
        botId: input.botId,
        kind: "seller_request",
        dedupeKey: `noaddr:${buyerId}`,
        by: "shop",
        buyerId,
        detail: {
          reason: "no_address",
          channel: event.channel,
          text: card.card.text.slice(0, 500),
        },
      });
      if (!opened.ok)
        console.error(`[v4:shop] дело «некуда ответить» не открылось: ${opened.code}`);
      // Карточку покупатель не видел. Шаг памяти возвращаем, как при failed:
      // следующее нажатие читается от экрана, который у него на самом деле.
      // Предложение и заказ остаются, повтор не создаст вторые.
      const back = keepAccepted(before, turn.memory);
      await saveMemory(db, {
        botId: input.botId,
        channel: event.channel,
        chatId: event.chatId,
        memory: back,
        rev: saved.rev,
      });
      return { sent: false, duplicate: false, lost: false, memory: back };
    }
    if (saved.state !== "saved" || !card || !input.send)
      return { sent: false, duplicate: false, lost: saved.state !== "saved", memory: turn.memory };
    // Отправка бросила исключение (обрыв, сбой клиента) — она могла дойти. Память уже
    // записана, событие отмечено: не отпускаем его на повтор и не откатываем шаг,
    // как при «unknown» (Дыры 14). Иначе повтор вебхука прислал бы вторую карточку
    // от уже сдвинутого шага.
    let posted: Awaited<ReturnType<typeof postCard>>;
    try {
      posted = await postCard(card, event.chatId, input.send);
    } catch (e) {
      console.error(`[v4:shop] отправка карточки оборвалась, считаем «неизвестно»`, e);
      return { sent: true, duplicate: false, lost: false, memory: turn.memory };
    }
    // Память записана до отправки (выигравший шлёт один раз). Отправка точно не дошла
    // («failed», не «unknown») — возвращаем прежний шаг тем же условием на rev: на
    // экране у покупателя старое сообщение, и следующее нажатие читается от него.
    // Покупатель, предложение и заказ, созданные ходом, остаются: они уже в книге,
    // и повтор нажатия должен найти их, а не создать второй заказ.
    if (posted.outcome === "failed") {
      const back = keepAccepted(before, turn.memory);
      await saveMemory(db, {
        botId: input.botId,
        channel: event.channel,
        chatId: event.chatId,
        memory: back,
        rev: saved.rev,
      });
      return { sent: false, duplicate: false, lost: false, memory: back };
    }
    // Id из ответа пишем в память. Пустой ответ стирает прежний id: следующее
    // сообщение статуса будет одним новым, а не правкой чужой карточки.
    if (posted.outcome === "sent" && posted.messageId !== turn.memory.messageId) {
      turn.memory.messageId = posted.messageId;
      await saveMemory(db, {
        botId: input.botId,
        channel: event.channel,
        chatId: event.chatId,
        memory: turn.memory,
        rev: saved.rev,
      });
    }
    return {
      sent: posted.outcome === "sent" || posted.outcome === "unknown",
      duplicate: false,
      lost: false,
      memory: turn.memory,
    };
  } catch (e) {
    await db.call("release_inbound", {
      p_bot_id: input.botId,
      p_channel: `card:${event.channel}`,
      p_external_id: event.eventId,
    });
    throw e;
  }
}

function automationOf(v: unknown): { id: string; at: number } | null {
  if (!v || typeof v !== "object") return null;
  const a = v as { id?: unknown; at?: unknown };
  if (typeof a.id !== "string" || a.id.length > 64 || typeof a.at !== "number") return null;
  return { id: a.id, at: a.at };
}

/** Варианты шага оформления по номерам (Direct): только строки и не больше 30. */
function choicesOf(v: unknown): { data: string[]; at: number } | null {
  if (!v || typeof v !== "object") return null;
  const c = v as { data?: unknown; at?: unknown };
  if (!Array.isArray(c.data) || c.data.length > 30 || typeof c.at !== "number") return null;
  if (!c.data.every((d) => typeof d === "string" && d.length <= 64)) return null;
  return { data: c.data as string[], at: c.at };
}
