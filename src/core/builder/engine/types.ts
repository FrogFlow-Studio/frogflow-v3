import type { Lang } from "@/core/builder/spec";

/** Входящее событие, уже разобранное адаптером канала. */
export type Inbound =
  | { kind: "command"; chatId: string; command: string; languageCode?: string; userName?: string }
  | { kind: "text"; chatId: string; text: string; languageCode?: string; userName?: string }
  | { kind: "callback"; chatId: string; data: string; languageCode?: string; userName?: string }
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
  /** Либо data для нажатия, либо ссылка. */
  data?: string;
  url?: string;
}

export interface OutMessage {
  chatId: string;
  text: string;
  buttons?: OutButton[];
  media?: { kind: "photo" | "video" | "document"; url: string };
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

/** Хранилище данных одного бота. */
export interface BotStore {
  getConversation(chatId: string): Promise<Conversation | null>;
  /**
   * Сохраняет разговор, если его rev в базе равен expectedRev (null — записи ещё нет).
   * Возвращает false, если кто-то успел изменить разговор раньше.
   */
  saveConversation(conv: Conversation, expectedRev: number | null): Promise<boolean>;
  listRows(table: string): Promise<Row[]>;
  insertRow(table: string, row: Row): Promise<void>;
  /**
   * Атомарно занимает ключ (слот записи, остаток товара) за владельцем.
   * "mine" — ключ уже занят этим же владельцем (повтор события), считать успехом.
   */
  claim(key: string, owner: string): Promise<"claimed" | "mine" | "taken">;
  /** Освобождает ключ, только если он занят этим владельцем. */
  release(key: string, owner: string): Promise<void>;
  /** Занятые ключи с префиксом: для показа свободных слотов. */
  claimedKeys(prefix: string): Promise<Set<string>>;
  /** Следующее значение счётчика (номера заказов): атомарно, без повторов. */
  nextSeq(name: string): Promise<number>;
  /** Создаёт или заменяет задачу с тем же ключом. */
  putJob(job: Job): Promise<void>;
  cancelJob(key: string): Promise<void>;
  /** Задачи со сроком не позже now, по возрастанию at и ключа. */
  dueJobs(now: string, limit: number): Promise<Job[]>;
  /** Атомарно забирает задачу на выполнение. false — её уже забрал другой исполнитель или отменили. */
  takeJob(key: string, at: string): Promise<boolean>;
}

/** Куда отправлять сообщения. Реализация отвечает за тайм-ауты и не повторяет отправку вслепую. */
export interface Outbox {
  send(msg: OutMessage): Promise<void>;
  notifyOwner(text: string): Promise<void>;
  /**
   * Одноразовая ссылка-приглашение в закрытый канал или группу (createChatInviteLink,
   * member_limit 1). Бросает ошибку, если бот не админ канала или Telegram отказал.
   */
  createInvite(channel: string, opts: { name: string; expireAt?: string }): Promise<string>;
  /** Убрать участника из канала или группы, оставив возможность вернуться по новой ссылке. */
  removeMember(channel: string, userId: string): Promise<void>;
  /** Отправить счёт: Stars — сообщением-счётом Telegram, эквайер — ссылкой на оплату. */
  sendInvoice(invoice: Invoice): Promise<void>;
}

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
  ownerNotes: string[];
  rows: Array<{ table: string; row: Row }>;
  jobs: Array<{ op: "put"; job: Job } | { op: "cancel"; key: string }>;
  invites: Invite[];
  invoices: Invoice[];
  kicks: Array<{ channel: string; userId: string; failNote: string }>;
}

export interface BlockContext {
  conv: Conversation;
  /** Чтение и атомарные заявки на ключи; обычные записи — через effects. */
  store: Pick<BotStore, "listRows" | "claim" | "release" | "claimedKeys" | "nextSeq">;
  /** Текущее время (подменяется в тестах). */
  now: Date;
  /** data для кнопки, которую обработает этот же блок. */
  callback: (payload: string) => string;
  effects: Effects;
  params: Record<string, unknown>;
  t: (text: Partial<Record<Lang, string>>) => string;
}

/**
 * Готовый блок движка. Возвращает, куда идти дальше: "next", "fail" или "wait"
 * (блок сам отправил сообщение и ждёт ответа; повторный вызов придёт с input).
 */
export interface Block {
  run(ctx: BlockContext, input?: Inbound): Promise<"next" | "fail" | "wait">;
}
