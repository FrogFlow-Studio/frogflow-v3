import type { BotSpec, Lang, Media } from "@/core/builder/spec";
import type { Mark } from "@/core/builder/spec/markup";
import type { AiAsk, AiReply, AskJob } from "../ai/ask";
import type { OwnerTexts } from "./owner-texts";

/** Файл от клиента: идентификатор канала, по нему файл можно переслать. */
export interface InFile {
  id: string;
  kind: "photo" | "document" | "voice" | "audio" | "video" | "video_note";
  /** Файл пришёл в составе альбома. */
  grouped?: boolean;
  /** Длина голосового, если канал её сообщил. */
  seconds?: number;
}

type Who = { chatId: string; languageCode?: string; userName?: string };

/** Входящее событие, уже разобранное адаптером канала. */
export type Inbound =
  | {
      kind: "command";
      chatId: string;
      command: string;
      /** Хвост ссылки t.me/<бот>?start=…: латиница, цифры, _ и -. */
      arg?: string;
      languageCode?: string;
      userName?: string;
    }
  /** Пустой text — голос, видео и прочее, чего бот не читает. */
  | ({ kind: "text"; text: string; messageId?: number } & Who)
  /** Нажата кнопка. message — под каким сообщением: его бот может поправить на месте. */
  | ({ kind: "callback"; data: string; message?: { id: number; media: boolean } } & Who)
  /** Клиент поделился контактом; own — это его собственный номер (подтвердил Telegram). */
  | ({ kind: "contact"; phone: string; own: boolean } & Who)
  | ({ kind: "location"; lat: number; lng: number } & Who)
  /** Ответ приложения внутри чата: строка, которую страница передала через sendData. */
  | ({ kind: "web_app"; data: string } & Who)
  | ({ kind: "file"; file: InFile; messageId?: number } & Who)
  /** Ответ в родном опросе; options пуст, если клиент отозвал голос. */
  | ({ kind: "poll"; pollId: string; options: number[] } & Who)
  /** Продавец нажал «Не пришли» под переводом. */
  | ({ kind: "transfer_missing"; invoiceId: string } & Who)
  /** Продавец ответил клиенту сам: дальше клиент пишет ему, а не боту. */
  | ({ kind: "seller_reply" } & Who)
  /** Продавец отменил запись клиента. */
  | ({ kind: "booking_cancel"; booking: string } & Who)
  /** Продавец поменял столбцы строки этого клиента. О новом статусе бот пишет сам. */
  | ({ kind: "row_set"; table: string; id: string; set: Row } & Who)
  /**
   * Продавец вернул деньги. was — сколько по этой оплате вернули раньше: повторное нажатие
   * несёт старое число и второй раз ничего не записывает.
   */
  | ({
      kind: "refund";
      paymentId: string;
      provider: string;
      amount: number;
      was: number;
      by: string;
    } & Who)
  /** Нажата кнопка рассылки, которая ведёт в шаг бота. Шаг берётся из самой рассылки. */
  | ({ kind: "jump"; step: string } & Who)
  /**
   * Чужой сервис ответил на отправленные данные; без body — отказал или промолчал.
   * hop — сколько таких ответов подряд бот обработал сам, без клиента.
   */
  | ({ kind: "service"; step: string; call: string; body?: string; hop: number } & Who)
  /** ИИ ответил на то, о чём просил бот. question движок подставляет сам. */
  | ({
      kind: "ai";
      ask: string;
      job: AskJob["job"];
      step: string;
      reply: AiReply;
      question?: string;
    } & Who)
  /** Чужой сервис сообщил о событии клиента: заказ отправлен, урок открыт. id — номер события. */
  | ({ kind: "signal"; code: string; data: unknown; id?: string } & Who)
  /** Человек попросился в закрытый канал или группу. */
  | ({ kind: "join"; channel: string; title?: string } & Who)
  /** Продавец вернул клиента боту. */
  | ({ kind: "release" } & Who)
  /** Сработала отложенная задача: запустить шаг для пользователя. */
  | {
      kind: "timer";
      chatId: string;
      step: string;
      jobKey: string;
      languageCode?: string;
      userName?: string;
    }
  /**
   * Подтверждённая эквайером оплата. Адаптер шлёт её только после проверки подписи вебхука
   * и статуса платежа; paymentId уникален у эквайера (повтор вебхука несёт тот же id).
   */
  | {
      kind: "payment";
      chatId: string;
      paymentId: string;
      amount: number;
      currency: string;
      provider: string;
      /** Что оплачено: код товара или тарифа из счёта. */
      product?: string;
      /** Номер нашего счёта (из payload или заказа у эквайера): сумма сверяется со счётом. */
      invoiceId?: string;
      /** Кто из продавцов подтвердил перевод (для журнала). */
      confirmedBy?: string;
      /** Остаток после предоплаты: продавец получил его сам. */
      rest?: true;
      /** Касса говорит, что оплачено не полностью: в журнал, но не «оплачено». */
      partial?: true;
      /** Что касса сообщила о списании: другая валюта карты, другая сумма. */
      note?: string;
      languageCode?: string;
      userName?: string;
    };

/** Отложенная задача бота. Ключ уникален в пределах бота: `${chatId}:${key}`. */
export interface Job {
  key: string;
  chatId: string;
  step: string;
  /** Момент запуска, ISO UTC. */
  at: string;
}

export interface OutButton {
  text: string;
  /** Что-то одно: data для нажатия, ссылка, страница внутри Telegram или текст в буфер. */
  data?: string;
  url?: string;
  app?: string;
  copy?: string;
  /** В одном ряду с прошлой кнопкой (spec/buttons.ts). */
  join?: boolean;
  /** Номер эмодзи Premium перед подписью. */
  icon?: string;
  style?: "primary" | "success" | "danger";
}

export interface OutMenu {
  rows: string[][];
  hint?: string;
}

export interface OutMessage {
  chatId: string;
  text: string;
  buttons?: OutButton[];
  /** Сколько кнопок в ряд, по умолчанию одна. */
  columns?: number;
  /** url — адрес или идентификатор файла канала. */
  media?: { kind: Media["kind"]; url: string; name?: string };
  album?: Array<{ kind: "photo" | "video"; url: string; text?: string; marks?: Mark[] }>;
  /** Оформление слов в text. */
  marks?: Mark[];
  /** Точка на карте; text при этом пуст. */
  place?: { lat: number; lng: number; title?: string; address?: string };
  /** Карточка контакта; text при этом пуст. */
  contact?: { phone: string; name: string };
  /** Секунд «печатает…» до отправки. */
  typing?: number;
  pin?: boolean;
  /** Удалить в этот момент, ISO UTC. */
  deleteAt?: string;
  /**
   * Кнопка под полем ввода: попросить номер или место, открыть приложение внутри чата (url).
   * more — обычные кнопки рядом: «Назад», «Пропустить», они приходят текстом.
   */
  request?: {
    kind: "contact" | "location" | "web_app";
    text: string;
    url?: string;
    more?: string[];
  };
  /** Таблица моноширинным шрифтом после text; after — строка под ней. */
  mono?: string;
  after?: string;
  /** Поправить это сообщение вместо отправки нового. */
  edit?: { id: number };
  /** Постоянное меню под полем ввода: подписи по рядам. */
  menu?: OutMenu;
  /** Убрать кнопку под полем ввода. */
  removeKeyboard?: boolean;
  /** Опрос; text — вопрос. step нужен, чтобы ответ нашёл свой шаг. */
  poll?: { step: string; options: string[]; correct?: number; explanation?: string };
}

/** Сообщение продавцу. Кнопки обрабатывает engine.ownerAction. */
export interface OwnerNote {
  text: string;
  buttons?: OutButton[];
  media?: { kind: "photo" | "document"; url: string };
  /** Несколько фото клиента. */
  photos?: string[];
  /** О чём записка: money и trouble приходят сразу, chat ждёт конца тихих часов продавца. */
  about?: "money" | "chat" | "trouble";
  /** Чат клиента, о котором записка: ответ продавца на неё уходит туда. */
  chat?: string;
  /** Номер сообщения клиента, которое нужно показать продавцу как есть: голос, видео, фото с подписью. */
  forward?: number;
}

export type Value = string | number | boolean | null;
export type Row = Record<string, Value>;
export type Vars = Record<string, Value | Row>;

export interface Conversation {
  chatId: string;
  lang: Lang;
  /** Шаг, который ждёт ответа пользователя, или null, если разговор не начат или закончен. */
  waiting: string | null;
  /** "bot" — отвечает бот, "operator" — разговор передан человеку. */
  mode: "bot" | "operator";
  vars: Vars;
  /** Версия записи для условного обновления. */
  rev: number;
}

/** Строка таблицы с её номером в хранилище: по номеру строку находят кнопки. */
export interface StoredRow {
  id: string;
  row: Row;
}

/** Всё, что событие меняет в хранилище. Записывается целиком или не записывается совсем. */
export interface Commit {
  conv: Conversation;
  /** Версия, которую прочитали; null — разговора ещё не было. */
  expectedRev: number | null;
  rows: Array<{ table: string; row: Row }>;
  /** Дописать поля строкам, у которых поле id равно указанному. */
  updates: Array<{ table: string; id: string; set: Row }>;
  /** vars — готовый снимок для задачи; без него берутся нынешние ответы. */
  jobs: Array<{ op: "put"; job: Job; vars?: string } | { op: "cancel"; key: string }>;
}

/** Хранилище данных одного бота. */
export interface BotStore {
  getConversation(chatId: string): Promise<Conversation | null>;
  /** false — разговор успел изменить кто-то другой, ничего не записано. */
  commit(c: Commit): Promise<boolean>;
  /** Страница строк в порядке добавления. */
  listRecords(table: string, page: { offset: number; limit: number }): Promise<StoredRow[]>;
  getRecord(table: string, recordId: string): Promise<Row | null>;
  /** Строки, у которых поле id равно указанному (счёт, оплата). */
  findRows(table: string, id: string): Promise<Row[]>;
  /**
   * Атомарно занимает ключ (слот записи, остаток товара) за владельцем.
   * "mine" — ключ уже занят этим же владельцем (повтор события), считать успехом.
   */
  claim(key: string, owner: string): Promise<"claimed" | "mine" | "taken">;
  /** Освобождает ключ, только если он занят этим владельцем. */
  release(key: string, owner: string): Promise<void>;
  /** Занятые ключи с префиксом: для показа свободных слотов. */
  claimedKeys(prefix: string): Promise<Set<string>>;
  /** Кем занят ключ; null — свободен. */
  ownerOf(key: string): Promise<string | null>;
  /** Следующее значение счётчика (номера заказов): атомарно, без повторов. */
  nextSeq(name: string): Promise<number>;
  /** Вернуть взятую, но не выполненную задачу; новую с тем же ключом не затирает. */
  restoreJob(job: Job): Promise<void>;
  /**
   * Задачи со сроком не позже now, по возрастанию at и ключа. Без prefix — задачи клиентов,
   * с ним — только задачи пробы (test-chat.server.ts).
   */
  dueJobs(now: string, limit: number, prefix?: string): Promise<Job[]>;
  /** Атомарно забирает задачу на выполнение. false — её уже забрал другой исполнитель или отменили. */
  takeJob(key: string, at: string): Promise<boolean>;
}

/** Куда отправлять сообщения. Реализация отвечает за тайм-ауты и не повторяет отправку вслепую. */
export interface Outbox {
  /** Для опроса возвращает его номер в канале (по нему придёт ответ), для остального — номера сообщений. */
  send(msg: OutMessage): Promise<{ pollId?: string; ids?: number[] } | void>;
  /** Удалить отправленные сообщения. Уже удалённые и слишком старые — не ошибка. */
  erase?(chatId: string, ids: number[]): Promise<void>;
  notifyOwner(note: OwnerNote): Promise<void>;
  /**
   * Одноразовая ссылка-приглашение в закрытый канал или группу (createChatInviteLink,
   * member_limit 1). Бросает ошибку, если бот не админ канала или Telegram отказал.
   */
  createInvite(channel: string, opts: { name: string; expireAt?: string }): Promise<string>;
  /** Убрать участника из канала или группы, оставив возможность вернуться по новой ссылке. */
  removeMember(channel: string, userId: string): Promise<void>;
  /** Подписан ли человек на канал. null — узнать нельзя: бот не админ канала или Telegram молчит. */
  isMember(channel: string, userId: string): Promise<boolean | null>;
  /** Принять или отклонить заявку в закрытый канал. Бросает ошибку, если Telegram отказал. */
  answerJoin(channel: string, userId: string, approve: boolean): Promise<void>;
  /** Отправить данные клиента в чужой сервис. Отказ и тайм-аут — это ответ, а не ошибка. */
  callService(call: ServiceCall): Promise<ServiceResult>;
  /** Спросить ИИ за счёт владельца. Отказ, закрытый ИИ и тайм-аут — это ответ, а не ошибка. */
  askAi(ask: AiAsk): Promise<AiReply>;
  /** Отправить счёт: Stars — сообщением-счётом Telegram, эквайер — ссылкой на оплату. */
  sendInvoice(invoice: Invoice): Promise<void>;
}

/** Данные для чужого сервиса. id один на отправку: по нему сервис узнаёт повтор. */
export interface ServiceCall {
  id: string;
  chatId: string;
  step: string;
  url: string;
  data: Record<string, string>;
  /** Клиент ждёт ответа: после него разговор пойдёт дальше. */
  wait: boolean;
}
export type ServiceResult = { ok: true; body: string } | { ok: false; error: string };

/** Счёт на оплату. id уникален в боте; оплата засчитывается, только если сумма и валюта совпали. */
export interface Invoice {
  id: string;
  chatId: string;
  product: string;
  title: string;
  description: string;
  /** В единицах валюты: тенге, звёзды Telegram (XTR). */
  amount: number;
  currency: string;
  /** "stars" — Telegram Stars; иначе имя адаптера эквайера. */
  provider: string;
  /** Подписка Звёздами: Telegram сам списывает ту же сумму каждые 30 дней. */
  monthly?: true;
  /** Язык клиента: подпись кнопки оплаты и текст, если касса не открылась. */
  lang?: Lang;
}

/** Выдать ссылку-приглашение и отправить её сообщением; {link} в тексте заменяется ссылкой. */
export interface Invite {
  chatId: string;
  channel: string;
  name: string;
  text: string;
  expireAt?: string;
  /** Записка владельцу, если ссылку выдать не удалось. */
  failNote: string;
}

/** Всё, что шаг хочет сделать снаружи. Применяется только после успешного сохранения разговора. */
export interface Effects {
  messages: OutMessage[];
  ownerNotes: OwnerNote[];
  rows: Commit["rows"];
  updates: Commit["updates"];
  jobs: Commit["jobs"];
  invites: Invite[];
  invoices: Invoice[];
  calls: ServiceCall[];
  asks: AiAsk[];
  kicks: Array<{ channel: string; userId: string; failNote: string }>;
  joins: Array<{ channel: string; userId: string; approve: boolean; failNote: string }>;
  /** Ключи клиента, которые освободятся: время отменённой записи. */
  free: string[];
  /** Ключи, занятые в этом событии: не сохранилось событие — они свободны. */
  claimed: string[];
}

export interface BlockContext {
  conv: Conversation;
  /** Чтение и атомарные заявки на ключи; обычные записи — через effects. */
  store: Pick<
    BotStore,
    "listRecords" | "getRecord" | "findRows" | "claim" | "release" | "claimedKeys" | "nextSeq"
  >;
  /** Фразы для продавца на его языке. */
  owner: OwnerTexts;
  /** Текущее время (подменяется в тестах). */
  now: Date;
  /** Сегодня у владельца: 2026-12-31. */
  today: string;
  /** Таблицы, куда бот пишет заказы. */
  orderTables: string[];
  /** data для кнопки, которую обработает этот же блок. */
  callback: (payload: string) => string;
  effects: Effects;
  /** Сколько ответов чужих сервисов подряд обработано без клиента. */
  hop: number;
  /** Спросить ИИ, когда разговор сохранится. false — на сегодня у клиента хватит. */
  askAi: (job: AskJob) => boolean;
  /** Вопрос, на который ИИ ещё не успел ответить: клиент дописал его следующим сообщением. */
  asking: string;
  /** Оставить этот вопрос в силе. false — его и не было. */
  keepAsk: () => boolean;
  /** С каким вопросом клиента сюда привели, если он уже спросил. */
  asked: string | null;
  params: Record<string, unknown>;
  /** Код этого шага. */
  step: string;
  /** Параметры другого шага-блока; null — такого шага больше нет. */
  blockParams: (step: string) => Record<string, unknown> | null;
  /** Свежая строка таблицы, из которой клиент выбирал переменную name. */
  findRow: (name: string, fits: (row: Row) => boolean) => Promise<Row | null>;
  /** Таблицы бота: виды столбцов и их варианты. */
  tables: BotSpec["tables"];
  t: (text: Partial<Record<Lang, string>>) => string;
  /** Подстановка для таблиц: ответы кнопкой словами, на основном языке бота. */
  stored: (template: string) => string;
  isMember: Outbox["isMember"];
  /** Имя и номер клиента для записки продавцу. */
  who: string;
  /** Адрес приложений этого бота внутри чата (без «/» в конце); null — приложений нет. */
  appBase: string | null;
  /** Ссылка на бота https://t.me/<имя>; null — имя бота неизвестно. */
  botLink: string | null;
}

/**
 * Готовый блок движка. Возвращает, куда идти дальше: "next", "fail" или "wait"
 * (блок сам отправил сообщение и ждёт ответа; повторный вызов придёт с input). "stop" — всё
 * сказано, идти некуда; "paid" — платить нечего, счёт покрыли код или сертификат.
 */
export interface Block {
  run(ctx: BlockContext, input?: Inbound): Promise<"next" | "fail" | "wait" | "stop" | "paid">;
}
