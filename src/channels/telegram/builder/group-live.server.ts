import type { BotSpec, Lang } from "@/core/builder/spec";
import { groupAnswer, helloText, type GroupText } from "@/core/builder/engine/group";
import { OWNER } from "@/core/builder/engine/owner-texts";
import { SYSTEM } from "@/core/builder/engine/i18n";
import { builderStore } from "@/core/builder/store.server";
import { sellerLocale } from "@/core/catalog/low-stock";
import { isBlocked } from "@/core/customers/customers";
import { adminRecipients } from "@/core/notify/recipients";
import { takeShared } from "@/core/storefront/rate-limit";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { TelegramApi } from "../api";
import { escapeHtml } from "../copy";
import { notifyAdminsHtml } from "../notify";
import { humanButton, type ParsedUpdate } from "./update";

/** Одинаковый ответ на слово — не чаще раза в минуту: группу бот не заваливает. */
const ANSWER_EVERY = { limit: 1, windowMs: 60_000 };

/** Снять ограничения: Telegram сам урежет права до обычных для этой группы. */
const ALL_RIGHTS = Object.fromEntries(
  [
    "can_send_messages",
    "can_send_audios",
    "can_send_documents",
    "can_send_photos",
    "can_send_videos",
    "can_send_video_notes",
    "can_send_voice_notes",
    "can_send_polls",
    "can_send_other_messages",
    "can_add_web_page_previews",
    "can_change_info",
    "can_invite_users",
    "can_pin_messages",
    "can_manage_topics",
  ].map((k) => [k, true]),
);

type GroupUpdate = Extract<ParsedUpdate, { type: "group_join" | "group_text" | "group_press" }>;

/** Бот в группе: приветствие новичка, проверка «не робот» и ответы на слова. */
export async function groupEvent(
  ctx: TenantContext,
  api: TelegramApi,
  spec: BotSpec,
  e: GroupUpdate,
): Promise<void> {
  if (e.type === "group_join") return hello(ctx, api, spec, e);
  if (e.type === "group_press") return human(ctx, api, spec, e);
  const answer = groupAnswer(spec, e.text, { name: e.name, lang: e.languageCode });
  if (!answer) return;
  // В группе продавцов бот присылает заказы: там он в разговор не вмешивается.
  if ((await adminRecipients(ctx)).includes(String(e.chatId))) return;
  if (await isBlocked(ctx, e.from)) return;
  if (!(await takeShared(ctx, "builder_group", `${e.chatId}:${answer.i}`, ANSWER_EVERY))) return;
  await api.call("sendMessage", {
    ...message(answer),
    chat_id: e.chatId,
    reply_parameters: { message_id: e.messageId, allow_sending_without_reply: true },
  });
}

const langOf = (spec: BotSpec, code?: string): Lang => {
  const short = code?.slice(0, 2) as Lang | undefined;
  return short && spec.bot.languages.includes(short) ? short : spec.bot.defaultLanguage;
};

async function hello(
  ctx: TenantContext,
  api: TelegramApi,
  spec: BotSpec,
  e: Extract<GroupUpdate, { type: "group_join" }>,
): Promise<void> {
  const check = spec.group?.check === true;
  const lang = langOf(spec, e.languageCode);
  const text =
    helloText(spec, { name: e.name, lang: e.languageCode }) ??
    (check ? { text: SYSTEM.areYouHuman[lang].replace("{name}", e.name) } : null);
  if (!text) return;
  // Вступление приходит двумя событиями, а Telegram ещё и повторяет их: приветствие одно в день.
  const day = new Date().toISOString().slice(0, 10);
  const key = `grp:hi:${e.chatId}:${e.from}:${day}`;
  const store = builderStore(ctx);
  if ((await store.claim(key, "group")) !== "claimed") return;
  const muted =
    check &&
    (
      await api.call("restrictChatMember", {
        chat_id: e.chatId,
        user_id: e.from,
        permissions: { can_send_messages: false },
      })
    ).ok;
  await api.call("sendMessage", {
    ...message(text),
    chat_id: e.chatId,
    ...(muted
      ? {
          reply_markup: {
            inline_keyboard: [
              [{ text: SYSTEM.imHuman[lang], callback_data: humanButton(e.from, day) }],
            ],
          },
        }
      : {}),
  });
  if (!check || muted) return;
  // Прав нет: новичка поприветствовали, но проверить не можем. Владельцу — раз в день.
  if ((await store.claim(`blind:${e.chatId}:${day}`, "group")) !== "claimed") return;
  const owner = OWNER[await sellerLocale(ctx).catch(() => "ru" as const)];
  await notifyAdminsHtml(ctx, escapeHtml(owner.groupCheckOff), { kind: "delivery_failure" });
}

async function human(
  ctx: TenantContext,
  api: TelegramApi,
  spec: BotSpec,
  e: Extract<GroupUpdate, { type: "group_press" }>,
): Promise<void> {
  const lang = langOf(spec, e.languageCode);
  const answer = (text?: string) =>
    api.call("answerCallbackQuery", {
      callback_query_id: e.callbackQueryId,
      ...(text ? { text, show_alert: true } : {}),
    });
  if (e.from !== e.whom) return void (await answer(SYSTEM.notYourButton[lang]));
  // Один раз на приветствие: иначе старой кнопкой снял бы запрет тот, кого заглушил админ.
  const store = builderStore(ctx);
  const key = `grp:ok:${e.chatId}:${e.from}:${e.day}`;
  if ((await store.claim(key, "group")) !== "claimed") return void (await answer());
  const r = await api.call("restrictChatMember", {
    chat_id: e.chatId,
    user_id: e.from,
    permissions: ALL_RIGHTS,
  });
  if (!r.ok) {
    await store.release(key, "group");
    return void (await answer(SYSTEM.pressAgain[lang]));
  }
  await answer(SYSTEM.welcomeIn[lang]);
  await api.call("editMessageReplyMarkup", { chat_id: e.chatId, message_id: e.messageId });
}

const message = ({ text, marks }: GroupText) => ({
  text,
  ...(marks?.length ? { entities: marks } : {}),
});
