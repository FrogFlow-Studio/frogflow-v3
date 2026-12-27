/** Подмножество Update из Bot API, которое реально читает адаптер. */
export type TelegramUser = {
  is_bot?: boolean;
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
};

export type TelegramMessage = {
  message_id?: number;
  /** Когда отправлено, секунды Unix. */
  date?: number;
  chat: { id: number; type?: string; title?: string };
  from?: TelegramUser;
  /** Служебное сообщение группы: кто вступил. */
  new_chat_members?: TelegramUser[];
  text?: string;
  caption?: string;
  /** user_id — чей это контакт: свой (кнопка «Поделиться номером») или чужой, пересланный. */
  contact?: { phone_number: string; user_id?: number };
  location?: { latitude: number; longitude: number };
  /** Ответ приложения внутри чата (Telegram.WebApp.sendData) с кнопки под полем ввода. */
  web_app_data?: { data: string; button_text?: string };
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
  photo?: Array<{ file_id: string; file_size?: number }>;
  /** Голосовое сообщение (Ogg/Opus), «кружок» (mp4), видео и аудиофайл — ответ на задание. */
  voice?: { file_id: string; file_size?: number; duration?: number };
  video_note?: { file_id: string; file_size?: number };
  video?: { file_id: string; file_name?: string; file_size?: number };
  audio?: { file_id: string; file_name?: string; file_size?: number };
  /** Часть альбома: у всех сообщений одного альбома одинаковый. */
  media_group_id?: string;
  /** Ответ свайпом: на какое сообщение (нужен текст уведомления с меткой покупателя). */
  reply_to_message?: {
    message_id?: number;
    text?: string;
    caption?: string;
    from?: { is_bot?: boolean };
  };
  /** Оплата Telegram Stars прошла (счёт sendInvoice, валюта XTR). */
  successful_payment?: {
    currency: string;
    total_amount: number;
    invoice_payload: string;
    telegram_payment_charge_id?: string;
  };
  /** Telegram вернул Звёзды покупателю (refundStarPayment или поддержка Telegram). */
  refunded_payment?: {
    currency: string;
    total_amount: number;
    telegram_payment_charge_id: string;
  };
};

export type TelegramPreCheckoutQuery = {
  id: string;
  from: TelegramUser;
  currency: string;
  total_amount: number;
  invoice_payload: string;
};

export type TelegramCallbackQuery = {
  id: string;
  data?: string;
  from?: TelegramUser;
  message?: {
    chat?: { id: number };
    message_id?: number;
    /** Что в самом сообщении: от этого зависит, как его можно поправить на месте. */
    photo?: unknown[];
    video?: unknown;
    document?: unknown;
    reply_markup?: InlineKeyboard;
    /** Сообщение, на которое бот ответил этим (урок из бота: исходная ссылка продавца). */
    reply_to_message?: {
      text?: string;
      caption?: string;
      video?: { file_id: string };
      document?: { file_id: string; mime_type?: string };
    };
  };
};

export type TelegramUpdate = {
  update_id?: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
  pre_checkout_query?: TelegramPreCheckoutQuery;
  /** Голос в неанонимном опросе бота из конструктора; пустой option_ids — голос отозван. */
  poll_answer?: { poll_id: string; user?: TelegramUser; option_ids: number[] };
  /** Заявка в закрытый канал или группу; боту дают написать человеку, пока она открыта. */
  chat_join_request?: { chat: { id: number; title?: string }; from: TelegramUser };
  /** Изменение участника в чате, где бот — администратор (канал курса). */
  chat_member?: {
    chat: { id: number; type?: string; username?: string };
    old_chat_member?: { status?: string; is_member?: boolean };
    new_chat_member?: {
      status?: string;
      user?: TelegramUser;
    };
    invite_link?: { invite_link?: string };
  };
};

export type InlineButton = {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
};
export type InlineKeyboard = { inline_keyboard: InlineButton[][] };
