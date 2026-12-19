import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * ИИ-окно магазина (решение Якова 19.12): при входе в админку продавец
 * попадает в окно помощника, который умеет всё, что умеет админка. Свой
 * помощник у каждого магазина: магазин и роль — только из сессии.
 * Бухгалтеру закрыто (requireAdmin): помощник умеет больше его раздела.
 */

const guard = async () => {
  const g = await import("@/app/auth/guards.server");
  const ctx = await g.requireAdmin();
  const [role, who] = await Promise.all([g.adminRole(), g.adminIdentity()]);
  if (!who) throw new g.Unauthorized("admin");
  return { ctx, role, username: who.username };
};

/** Доступен ли помощник и открывать ли окно само (только при ИИ-балансе). */
export const shopAssistantStateFn = createServerFn({ method: "GET" }).handler(async () => {
  const { ctx } = await guard();
  return (await import("./shop-assistant.server")).shopAssistantState(ctx);
});

/** Стартовая страница помощника: сколько ждёт продавца и что недавно сделано (можно отменить). */
export const shopAssistantHomeFn = createServerFn({ method: "GET" }).handler(async () => {
  const who = await guard();
  return (await import("./shop-assistant.server")).shopAssistantHome(who);
});

const history = z
  .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(8000) }))
  .max(40);

/**
 * Реплика продавца помощнику — потоком: шаги и текст по мере печати, в конце
 * итог (ответ, сделанные вызовы и, если нужно, предложение под «Да»).
 */
export const shopAssistantAskFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        text: z.string().trim().min(1).max(4000),
        history: history.default([]),
        lang: z.enum(["ru", "kk", "en", "uz"]).default("ru"),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const who = await guard();
    const { askShopAssistant } = await import("./shop-assistant.server");
    const { assistantStream } = await import("@/app/assistant/stream");
    return assistantStream((onEvent) => askShopAssistant(who, data, undefined, onEvent), {
      kind: "failed",
    } as Awaited<ReturnType<typeof askShopAssistant>>);
  });

/** Ответ на предложение помощника: «Да» выполняет его один раз, «Нет» снимает. */
export const shopAssistantYesFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ id: z.string().min(1).max(120), yes: z.boolean() }).parse(d),
  )
  .handler(async ({ data }) => {
    const who = await guard();
    return (await import("./shop-assistant.server")).answerShopProposal(who, data.id, data.yes);
  });

/** «Отменить» под ответом помощника: вернуть как было то, что он сделал (7 дней). */
export const shopAssistantUndoFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().min(1).max(120) }).parse(d))
  .handler(async ({ data }) => {
    const who = await guard();
    return (await import("./shop-assistant.server")).undoShopAction(who, data.id);
  });

/** Разговор с помощником с сервера: тот же на любом устройстве (свой у каждого сотрудника). */
export const shopAssistantChatFn = createServerFn({ method: "GET" }).handler(async () => {
  const who = await guard();
  return (await import("@/app/assistant/chat.server")).loadShopChat(who.ctx, who.username);
});

/** Сохранить разговор после реплики; «Новый разговор» — пустой список. */
export const shopAssistantChatSaveFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ msgs: z.array(z.unknown()).max(40) }).parse(d))
  .handler(async ({ data }) => {
    const who = await guard();
    await (
      await import("@/app/assistant/chat.server")
    ).saveShopChat(who.ctx, who.username, data.msgs);
    return { ok: true as const };
  });
