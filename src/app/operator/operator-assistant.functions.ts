import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * ИИ-окно пульта оператора (Яков 19.12): при входе оператор попадает в окно
 * помощника, который умеет всё, что умеет пульт. Платит ключ платформы,
 * предел в день — $5 по умолчанию, поднимается здесь же.
 */

const guard = async () => (await import("@/app/auth/guards.server")).requireOperator();
const impl = () => import("./operator-assistant.server");

/** Доступен ли помощник, расход за сегодня и предел в день. */
export const operatorAssistantStateFn = createServerFn({ method: "GET" }).handler(async () => {
  await guard();
  return (await impl()).operatorAssistantState();
});

/** Реплика оператора помощнику — потоком (шаги, текст, итог), как у магазина. */
export const operatorAssistantAskFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        text: z.string().trim().min(1).max(4000),
        history: z
          .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(8000) }))
          .max(40)
          .default([]),
        lang: z.enum(["ru", "kk", "en", "uz"]).default("ru"),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    await guard();
    const { askOperatorAssistant } = await impl();
    const { assistantStream } = await import("@/app/assistant/stream");
    return assistantStream((onEvent) => askOperatorAssistant(data, undefined, onEvent), {
      kind: "failed",
    } as Awaited<ReturnType<typeof askOperatorAssistant>>);
  });

/** «Да»/«Нет» под предложением помощника оператора. */
export const operatorAssistantYesFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ id: z.string().min(1).max(120), yes: z.boolean() }).parse(d),
  )
  .handler(async ({ data }) => {
    await guard();
    return (await impl()).answerOperatorProposal(data.id, data.yes);
  });

/** Предел расхода помощника оператора в день, $ (только руками оператора, не помощником). */
export const setOperatorAssistantLimitFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ usd: z.number().positive().max(200) }).parse(d))
  .handler(async ({ data }) => {
    await guard();
    await (await impl()).setOperatorLimitUsd(data.usd);
    return { ok: true };
  });

/** Открывать ли окно помощника само при входе в пульт. */
export const setOperatorAssistantAutoOpenFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ on: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    await guard();
    await (await impl()).setOperatorAutoOpen(data.on);
    return { ok: true };
  });

/** «Отменить» под ответом помощника оператора (7 дней, один раз). */
export const operatorAssistantUndoFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().min(1).max(120) }).parse(d))
  .handler(async ({ data }) => {
    await guard();
    return (await impl()).undoOperatorAction(data.id);
  });

/** Разговор оператора с помощником с сервера: тот же на любом устройстве. */
export const operatorAssistantChatFn = createServerFn({ method: "GET" }).handler(async () => {
  await guard();
  return (await import("@/app/assistant/chat.server")).loadOperatorChat();
});

/** Сохранить разговор оператора после реплики; «Новый разговор» — пустой список. */
export const operatorAssistantChatSaveFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ msgs: z.array(z.unknown()).max(40) }).parse(d))
  .handler(async ({ data }) => {
    await guard();
    await (await import("@/app/assistant/chat.server")).saveOperatorChat(data.msgs);
    return { ok: true as const };
  });
