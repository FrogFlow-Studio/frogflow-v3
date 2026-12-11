import { sendInboxMessage, zernioRequest } from "@/channels/zernio/api.server";
import { classifyZernioFailure, zernioFailureOf } from "@/channels/zernio/errors";
import type { SendOutcome } from "../core/cases/cases";
import type { InstagramChannel } from "./channel";
import { postZernioCard, type SendInbox } from "./senders.server";

/**
 * Instagram через Zernio для ядра v4. Те же пути и поля, что у v3
 * (automations.server.ts: private-reply, публичный ответ по commentId;
 * api.server.ts: сообщение в переписку с кнопками). Ошибки разбирает только
 * src/channels/zernio/errors.ts (CLAUDE.md): «ambiguous» (500, тайм-аут,
 * нет ответа) — unknown, такое ядро не повторяет; остальное — failed.
 */

type Request = typeof zernioRequest;

const PER_CALL_MS = 10_000;

export function outcomeOf(e: unknown): SendOutcome {
  return classifyZernioFailure(zernioFailureOf(e)) === "ambiguous" ? "unknown" : "failed";
}

export function zernioInstagram(
  accountId: string,
  request: Request = zernioRequest,
  sendInbox: SendInbox = sendInboxMessage,
): InstagramChannel {
  const send = async (endpoint: string, body: Record<string, unknown>, key: string) => {
    try {
      // Ключ идемпотентности: повтор того же запроса Zernio не отправит второй раз.
      await request(endpoint, {
        method: "POST",
        body,
        idempotencyKey: key,
        timeoutMs: PER_CALL_MS,
      });
      return "sent" as const;
    } catch (e) {
      return outcomeOf(e);
    }
  };
  return {
    publicReply: (postId, commentId, text) =>
      // Тот же путь без commentId публикует НОВЫЙ комментарий — commentId обязателен.
      send(
        `/inbox/comments/${encodeURIComponent(postId)}`,
        { accountId, message: text, commentId },
        `v4-public:${postId}:${commentId}`,
      ),
    privateReply: (postId, commentId, text) =>
      // Первое сообщение — без кнопок: поле buttons не передаём совсем.
      send(
        `/inbox/comments/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}/private-reply`,
        { accountId, message: text },
        `v4-private:${postId}:${commentId}`,
      ),
    // Карточка после «+» — тем же отправителем, что карточки хода магазина (разбор 5.5):
    // одна обработка кнопок (не больше трёх, подпись в пределе Instagram) и итога.
    sendCard: async (conversationId, text, buttons) =>
      (
        await postZernioCard(
          { conversationId, accountId, channel: "instagram" },
          {
            text,
            buttons: buttons.map((b) => ({ label: b.label, data: `v4buy:${b.productId}` })),
          },
          sendInbox,
        )
      ).outcome,
  };
}
