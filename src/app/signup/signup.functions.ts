import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { SIGNUP_CLOSED, SIGNUP_CONTACT_RULE, SIGNUP_USERNAME_RULE } from "./refusals";
import { VERTICAL_KEYS } from "@/core/verticals/registry";
import { GOODS_NOTE_MAX, SIGNUP_GOODS } from "@/core/signup/origin";

const input = z.object({
  name: z.string().min(2).max(120),
  username: z.string().regex(/^[a-z0-9][a-z0-9_.-]{2,39}$/, SIGNUP_USERNAME_RULE),
  password: z.string().min(8).max(200),
  vertical: z.enum(VERTICAL_KEYS as [string, ...string[]]),
  /** Без контакта не связаться с тем, кто бросил настройку (24.12.2026, реклама Google). */
  contact: z.string().trim().min(5, SIGNUP_CONTACT_RULE).max(200),
  /** Товар не из списка ниш (core/signup/origin): кабинет без примеров, оператор поможет. */
  goods: z.enum(SIGNUP_GOODS).optional(),
  goodsNote: z.string().max(GOODS_NOTE_MAX).optional(),
  /** Приманка для ботов: поле скрыто, человек его не заполняет. */
  website: z.string().max(0).optional(),
  /** Задача со страницы и её решение браузером — см. challenge.ts. */
  challenge: z.string().max(200).optional(),
  answer: z.string().max(20).optional(),
  /** Откуда пришёл (utm/ref лендинга, страница ниши); мусор отбрасывается и регистрацию не срывает. */
  source: z.string().max(64).optional().catch(undefined),
  page: z.string().max(20).optional().catch(undefined),
  /** Код агентства-партнёра из ссылки `/signup?partner=…` (core/partners); чужой — без партнёра. */
  partner: z.string().max(30).optional().catch(undefined),
  /** Приглашение автора автором из ссылки `/signup?invite=…` (core/invites); подделка — без приглашения. */
  invite: z.string().max(80).optional().catch(undefined),
  /** Выбран «Свой бот»: работает, только пока пункт открыт (BUILDER_SIGNUP). */
  builder: z.boolean().optional(),
});

export const signupEnabledFn = createServerFn({ method: "GET" }).handler(async () => {
  const { env } = await import("@/config/env");
  if (env().SIGNUP_ENABLED !== "1")
    return { enabled: false as const, challenge: "", builder: false };
  const { issueChallenge } = await import("./challenge");
  return {
    enabled: true as const,
    challenge: issueChallenge(env().SESSION_SECRET),
    /** Пункт «Свой бот» в выборе ниши. */
    builder: env().BUILDER_SIGNUP === "1",
  };
});

/** Продавец регистрируется сам: магазин, логин, вход в админку. Токен бота подключит в настройках. */
export const signupFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => input.parse(d))
  .handler(async ({ data }) => {
    const { env } = await import("@/config/env");
    if (env().SIGNUP_ENABLED !== "1") throw new Error(SIGNUP_CLOSED);
    const { createClient } = await import("@/app/operator/operator.server");
    const { appSession } = await import("@/app/auth/session.server");
    const { clientIp, loginDelay } = await import("@/app/auth/login-guard.server");
    const { claimChallenge, ipHash, signupRefusal } = await import("./signup.server");
    const { challengeNonce, verifyChallenge } = await import("./challenge");
    await loginDelay();
    const failed = verifyChallenge(env().SESSION_SECRET, data.challenge, data.answer);
    if (failed) throw new Error(failed);
    const nonce = challengeNonce(data.challenge!)!;
    const hash = ipHash(clientIp());
    const refusal = await signupRefusal(hash, nonce);
    if (refusal) throw new Error(refusal);
    const claimed = await claimChallenge(nonce);
    if (claimed) throw new Error(claimed);
    const username = data.username.toLowerCase();
    const { signupChoice } = await import("./builder-choice");
    const choice = signupChoice(
      data.vertical,
      Boolean(data.builder),
      env().BUILDER_SIGNUP === "1",
      data.goods,
    );
    const { signupOrigin } = await import("@/core/signup/origin");
    const origin = signupOrigin({
      source: data.source,
      page: data.page,
      goods: choice.goods,
      goodsNote: data.goodsNote,
    });
    const id = await createClient({
      name: data.name.trim(),
      ownerId: username,
      vertical: choice.vertical,
      ownerContact: data.contact,
      admin: { username, password: data.password },
      actor: "signup",
      ipHash: hash,
      challenge: nonce,
      signup: origin,
    });
    // «Свой бот»: раздел конструктора открыт сразу, примеров товаров ниши не нужно.
    if (choice.builder)
      await (
        await import("@/core/tenant/resolve.server")
      ).patchTenantSettings(id, {
        builder_on: true,
      });
    // Партнёр из ссылки: только существующий код. Сбой не ломает регистрацию.
    try {
      const { partnerForSignup } = await import("@/app/operator/partners.server");
      const partner = await partnerForSignup(data.partner);
      if (partner)
        await (await import("@/core/tenant/resolve.server")).patchTenantSettings(id, { partner });
    } catch (e) {
      console.error(`[signup] partner for ${id}: ${e instanceof Error ? e.message : e}`);
    }
    // Приглашение автора: только подписанный токен живого магазина на v2. Сбой не ломает регистрацию.
    try {
      if (data.invite) {
        const { inviterForSignup, recordInvite } = await import("@/app/invites/invites.server");
        const inviter = await inviterForSignup(data.invite);
        if (inviter) await recordInvite(id, inviter);
      }
    } catch (e) {
      console.error(`[signup] invite for ${id}: ${e instanceof Error ? e.message : e}`);
    }
    // Пробный период (Pro, TRIAL_TIER) включается сам. Сбой не ломает регистрацию:
    // магазин уже создан, оператор включит пробный период кнопкой.
    let trial = true;
    try {
      const { nicheForVertical } = await import("@/core/plans/registry");
      if (nicheForVertical(choice.vertical))
        await (await import("@/app/operator/plans.server")).startTrial(id, "signup");
    } catch (e) {
      trial = false;
      console.error(`[signup] trial for ${id} failed: ${e instanceof Error ? e.message : e}`);
    }
    // Оператору в Telegram: кто пришёл и откуда. Сама ничего не бросает и ждёт не дольше предела.
    await (
      await import("./signup-notify.server")
    ).notifySignup({
      botId: id,
      name: data.name.trim(),
      vertical: choice.vertical,
      contact: data.contact,
      origin,
      trial,
    });
    const { requireTenant, tenantContext } = await import("@/core/tenant/resolve.server");
    // Магазин не пустой: 2–3 категории и скрытые примеры товаров ниши. Сбой
    // набора не ломает регистрацию — «Добавить примеры» остаётся на «Обзоре».
    try {
      // Товар не из списка: примеры учебных материалов ему не подходят.
      if (!choice.builder && !choice.goods) {
        const { applyNicheTemplate } = await import("@/core/templates/apply.server");
        await applyNicheTemplate(tenantContext(await requireTenant({ by: "id", value: id })));
      }
    } catch (e) {
      console.error(`[signup] starter for ${id} failed: ${e instanceof Error ? e.message : e}`);
    }
    const { loginInTenant } = await import("@/core/auth/roles");
    const { adminStamp } = await import("@/app/auth/guards.server");
    const login = loginInTenant(await requireTenant({ by: "id", value: id }), username);
    await (
      await appSession()
    ).update({
      admin: {
        botId: id,
        username,
        role: "owner",
        stamp: adminStamp(id, username, login?.passwordHash),
        ...(await import("@/app/auth/session-id")).issueSession(),
      },
    });
    return { ok: true as const, botId: id, builder: choice.builder };
  });
