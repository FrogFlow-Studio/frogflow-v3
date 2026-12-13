/**
 * Память хода магазина и общие типы (разбор 8.10: shop-turn по частям).
 */

import type { AgentModel } from "../../agent/model";
import type { AgentResult } from "../../agent/run";
import type { V4Db } from "../../core/db";
import type { CardButton, CardChannel, Delivery } from "../card";
import type { ModuleKey } from "@/core/modules/registry";
import { emptyDraft, type CheckoutDraft, type CheckoutShop } from "../checkout-card";

/** Модули тарифа магазина (tenant.modules). Нет объекта — всё включено (тесты хода). */
export type ShopModules = Partial<Record<ModuleKey, boolean>> | undefined;

/**
 * «Пригласи друга» (095): имя бота для ссылки ref_<id> и процент скидки продавца
 * (настройка v3 referral_discount_percent). Читается только когда нужен.
 */
export type ShopReferral = { botUsername?: string; percent: () => Promise<number> };
export function moduleOn(mods: ShopModules, key: ModuleKey): boolean {
  return mods === undefined || mods[key] === true;
}

/** Вариантов в одной карточке не больше: Telegram показывает их кнопками в столбик. */
export const VARIANTS_MAX = 12;

export type ShopMemory = {
  messageId: string | null;
  page: number;
  draft: CheckoutDraft;
  offerId: string | null;
  orderId: string | null;
  buyerId: string | null;
  handoff: boolean;
  /** Покупатель нажал «Я оплатил»: карточка просит фото чека. */
  askReceipt?: boolean;
  /** Покупатель нажал «Промокод»: следующий текст — код (047). */
  askPromo?: boolean;
  /** Когда продавец последний раз ответил руками (мс): свободный текст покупателя бот не трогает. */
  sellerAt?: number;
  /** Direct: когда показали список товаров (мс) — слова после него получат одну подсказку про номер. */
  listedAt?: number;
  /** Подсказку про номер после этого списка уже дали. */
  listHinted?: boolean;
  /**
   * Товары последней выдачи поиска или метки (#тег) по порядку номеров в ней.
   * Пока список свежий, «1» значит первый товар выдачи, а не каталога.
   */
  found?: string[];
  /** Варианты товара, показанные списком (096): «2» в Direct — второй вариант. */
  variants?: string[];
  /** «Купить» по купленному: о каком заказе уже сказали (товар:номер:состояние) — повтор молчит. */
  ownedKey?: string;
  /**
   * Продавец проверяет магазин глазами покупателя из своего чата уведомлений
   * (/buyer, разбор 4.13): его сообщения идут ходом покупателя до /seller.
   */
  asBuyer?: true;
  /** Когда последний раз ответили на голосовое или фото вне оплаты (мс): не чаще раза в 10 минут. */
  nonTextAt?: number;
  /** Заблокированному покупателю ответ «вы заблокированы» показан (мс): на слова и фото — не чаще раза в 10 минут. */
  blockedAt?: number;
  /**
   * Direct показывает три кнопки. Шаг оформления с большим числом вариантов
   * (даты, зоны, языки, способы) перечисляет их номерами в тексте; здесь —
   * данные кнопок по порядку номеров и когда показали (разбор 06.12, 11.1, 11.2).
   */
  choices?: { data: string[]; at: number };
  /** Когда по ссылке ?start=bday спросили день рождения (мс): ответ ждём 30 минут. */
  bdayAt?: number;
  /** Товар, чей кружок (139) уже показан под карточкой: повторное открытие его не шлёт. */
  circleShown?: string;
  /**
   * Раздел каталога, который смотрит покупатель (153): id (null — верх); rest — товары
   * без подраздела на этом уровне («Другие товары» в Direct).
   */
  cat?: { id: string | null; rest?: true };
  /** Квиз-подбор (126): на каком вопросе покупатель и теги его ответов. */
  quiz?: { q: number; tags: string[] };
  /**
   * Тест к уроку (156): урок, сколько попыток было при начале (по нему попытка
   * пишется один раз), текущий вопрос, ответы на прошлые и отмеченное в текущем.
   */
  lessonQuiz?: { l: string; n: number; q: number; a: number[][]; s: number[] };
  /** Какое правило Zernio последним написало покупателю и когда (мс): «+» — его вторая ступень. */
  automation?: { id: string; at: number };
};

/**
 * Что из памяти уже принято книгой, а не просто показано (разбор 8.8). Покупатель,
 * предложение, заказ и передача продавцу записаны в базе (buyers, offers, orders,
 * дело handoff) в ходе хода. Если карточка точно не дошла, экран возвращается к
 * прежнему (страница, оформление, выдача, «ждём чек»), а принятое остаётся:
 * повтор нажатия найдёт тот же заказ, а бот не заговорит поверх продавца.
 */
const ACCEPTED_MEMORY = ["buyerId", "offerId", "orderId", "handoff"] as const;

/** Прежний экран и принятое этим ходом: память после точно не дошедшей карточки. */
export function keepAccepted(before: ShopMemory, after: ShopMemory): ShopMemory {
  const back: ShopMemory = { ...before };
  for (const key of ACCEPTED_MEMORY) (back as Record<string, unknown>)[key] = after[key];
  return back;
}

/** Вторая ступень правила Zernio: текст и кнопки из меты правила; null — у правила её нет. */
export type SecondStep = (
  automationId: string,
) => Promise<{ text: string; buttons: CardButton[] } | null>;

/** Сколько после сообщения автоматизации «+» считается ответом на него (окно Instagram). */
export const AUTOMATION_MS = 24 * 60 * 60_000;

/**
 * Продавец ответил покупателю руками — бот 30 минут не отвечает на свободный
 * текст этого покупателя (как v3, Б3). Кнопки, «каталог», /start и чек — отвечает:
 * это явные команды, деньги и заказ покупателя паузу не ждут.
 */
export const SELLER_PAUSE_MS = 30 * 60_000;
/** Сколько после списка в Direct слова считаются ответом на него. */
export const LIST_HINT_MS = 30 * 60_000;

/** Сколько товаров выдачи поиска показываем и помним по номерам. */
export const FOUND_MAX = 20;

/** Один ответ на «не текст» (голосовое, фото вне оплаты) не чаще, чем раз в это время (как v3, Б6). */
export const NON_TEXT_WINDOW_MS = 10 * 60_000;

/**
 * Ссылка шлюза на оплату остатка заказа. null — выдать не получилось
 * (шлюз не настроен, не принимает валюту, не ответил). Адаптер канала
 * строит её из настроек продавца; ядро о ключах шлюзов не знает.
 */
export type PayLinker = (order: {
  orderId: string;
  no: number;
  kind: string;
  dueMinor: number;
  currency: string;
}) => Promise<string | null>;

/**
 * Кладёт байты чека в бакет payment-proofs. Путь — ключ объекта.
 * Ход сам в хранилище не ходит: без этой функции в базе остаётся только путь и хеш.
 */
export type SaveProof = (path: string, bytes: Uint8Array) => Promise<void>;

export type ShopTap =
  /** payload — метка из t.me/<бот>?start=<метка> (shop-hook, startTap). */
  | { kind: "start"; payload?: string }
  | { kind: "button"; data: string }
  | { kind: "text"; text: string }
  | { kind: "voice" }
  | { kind: "reaction" }
  | { kind: "photo"; bytes: Uint8Array }
  | { kind: "story"; productId: string }
  | { kind: "refresh" }
  /** Продавец ответил покупателю руками (исходящее Zernio): бот замолкает на время. */
  | { kind: "seller" }
  /**
   * Автоматизация Zernio написала покупателю в Direct по комментарию (решение
   * Якова 06.12: comment-to-DM шлёт Zernio, v4 сам не шлёт). Запоминаем правило:
   * «+» покупателя получит его вторую ступень.
   */
  | { kind: "automation"; automationId: string };

export type ShopTurnResult = {
  memory: ShopMemory;
  delivery: Delivery | null;
  silent: boolean;
};

export function emptyMemory(): ShopMemory {
  return {
    messageId: null,
    page: 0,
    draft: emptyDraft(),
    offerId: null,
    orderId: null,
    buyerId: null,
    handoff: false,
  };
}

export function draftStarted(draft: CheckoutDraft): boolean {
  return Boolean(
    draft.lang ||
    draft.country ||
    draft.payMethod ||
    draft.fulfillment ||
    draft.date ||
    draft.zone ||
    draft.address ||
    draft.phone,
  );
}

/** Кнопки просмотра: не снимают разговор с человеком. */
export const BROWSE_TAP =
  /^(?:nav:|open:|cat:|lesson:|lessons$|lives$|cart$|back$|catalog$|quiz$|qz:|lq:|lqa:|lqd:)/;
/** Сколько номера шага оформления в Direct считаются ответом на него. */
export const CHOICE_MS = 30 * 60_000;

/** Сколько отмена закрыта, пока шлюз ещё не ответил. Дольше — только живая ссылка. */
export const PAY_LINK_HOLD_MS = 2 * 60_000;
export const ORDER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Вход хода магазина: одно событие покупателя и память его чата. */
export type ShopTurnInput = {
  botId: string;
  channel: CardChannel;
  chatId: string;
  shop: CheckoutShop;
  memory: ShopMemory;
  tap: ShopTap;
  shopBase?: string;
  appUrl?: string;
  windowOpen?: boolean;
  payLink?: PayLinker;
  /** Номер события. Повтор того же номера карточку воронки второй раз не шлёт. */
  eventId?: string;
  /** Часы для окна «не текст» (тесты). */
  now?: number;
  /** Вторая ступень правила Zernio (Instagram). */
  secondStep?: SecondStep;
  /** Файл чека в Storage. В книгу пишется путь и хеш, не hex байтов. */
  saveProof?: SaveProof;
  /** «Пригласи друга» (095): имя бота и процент продавца. */
  referral?: ShopReferral;
  /**
   * ИИ-продавец на слова, которые не разобрал ни один шаг (разбор 20.4). Нет или
   * модель на стоянке — шаг пропускается, ход как без ИИ (дело продавцу).
   */
  agent?: ShopAgent;
};

export type ShopAgent = {
  model: AgentModel;
  /** Быстрая модель на простое; нет — всё отвечает model. */
  fastModel?: AgentModel;
  /** Расчёт и возврат брони кошелька — сервисная роль. */
  walletDb?: V4Db;
  markupBp: () => Promise<number>;
  /** Номер входящего: повтор вебхука модель второй раз не зовёт. */
  externalId: string | null;
  /**
   * Ответ модели на это событие. Ход повторяется, если память проиграла запись
   * (8.11): второй runAgent увидел бы duplicate и промолчал, а ответ первого
   * потерялся бы. Шаг кладёт ответ сюда, повтор берёт его же.
   */
  result?: AgentResult;
};
