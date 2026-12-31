import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { SIGNUP_CLOSED, SIGNUP_CONTACT_RULE, SIGNUP_USERNAME_RULE } from "./refusals";
import { signupContact } from "@/core/signup/contact";
import { SIGNUP_VERTICALS } from "./builder-choice";
import { SUPPORTED_LOCALES } from "@/core/i18n/locale";

const optStr = (max: number) => z.string().max(max).optional().catch(undefined);

const input = z.object({
  name: z.string().min(2).max(120),
  username: z.string().regex(/^[a-z0-9][a-z0-9_.-]{2,39}$/, SIGNUP_USERNAME_RULE),
  password: z.string().min(8).max(200),
  vertical: z.enum(SIGNUP_VERTICALS),
  contact: z.string().max(200).optional(),
  /** Приманка для ботов: поле скрыто, человек его не заполняет. */
  website: z.string().max(0).optional(),
  /** Задача со страницы и её решение браузером — см. challenge.ts. */
  challenge: z.string().max(200).optional(),
  answer: z.string().max(20).optional(),
  /** Язык формы регистрации — сохраняется как default_locale и язык админки. */
  locale: z.enum(SUPPORTED_LOCALES).optional().catch(undefined),
  /** Откуда пришёл (utm/ref лендинга, страница ниши, click IDs); мусор отбрасывается. */
  source: optStr(96),
  page: optStr(20),
  gclid: optStr(140),
  gbraid: optStr(140),
  wbraid: optStr(140),
  yclid: optStr(140),
  fbclid: optStr(140),
  utm_medium: optStr(120),
  utm_term: optStr(120),
  utm_content: optStr(120),
  landing: optStr(80),
  /** Код агентства-партнёра из ссылки `/signup?partner=…` (core/partners); чужой — без партнёра. */
  partner: optStr(30),
  /** Приглашение автора автором из ссылки `/signup?invite=…` (core/invites); подделка — без приглашения. */
  invite: optStr(80),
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

/** Стартовый ИИ-баланс при саморегистрации ($0.50 вместо $5 — защита от автофарма). */
const SELF_SIGNUP_AI_USD = 0.5;

/** Продавец регистрируется сам: магазин, логин, вход в админку. Токен бота подключит в настройках. */
export const signupFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => input.parse(d))
  .handler(async ({ data }) => {
    const { env } = await import("@/config/env");
    if (env().SIGNUP_ENABLED !== "1") throw new Error(SIGNUP_CLOSED);
    // Без телефона или Telegram новичку некому предложить помощь — до любых броней.
    const contact = signupContact(data.contact);
    if (!contact) throw new Error(SIGNUP_CONTACT_RULE);
    const { createClient } = await import("@/app/operator/operator.server");
    const { appSession } = await import("@/app/auth/session.server");
    const { clientIp, loginDelay } = await import("@/app/auth/login-guard.server");
    const { claimChallenge, claimIpSlot, ipHash, releaseChallenge, releaseIpSlot, signupRefusal } =
      await import("./signup.server");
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
    const slot = await claimIpSlot(hash);
    if ("error" in slot) {
      await releaseChallenge(nonce);
      throw new Error(slot.error);
    }
    const username = data.username.toLowerCase();
    const { signupChoice } = await import("./builder-choice");
    const choice = signupChoice(data.vertical, Boolean(data.builder), env().BUILDER_SIGNUP === "1");
    const { signupOrigin } = await import("@/core/signup/origin");
    const origin = signupOrigin({
      source: data.source,
      page: data.page,
      gclid: data.gclid,
      gbraid: data.gbraid,
      wbraid: data.wbraid,
      yclid: data.yclid,
      fbclid: data.fbclid,
      utm_medium: data.utm_medium,
      utm_term: data.utm_term,
      utm_content: data.utm_content,
      landing: data.landing,
    });
    let id: string;
    try {
      id = await createClient({
        name: data.name.trim(),
        ownerId: username,
        vertical: choice.vertical,
        ownerContact: contact,
        admin: { username, password: data.password },
        actor: "signup",
        ipHash: hash,
        challenge: nonce,
        signup: origin,
        locale: data.locale,
      });
    } catch (err) {
      // Логин/адрес занят: освобождаем бронь задачи и слота IP, чтобы человек смог исправить поле.
      await Promise.all([releaseChallenge(nonce), releaseIpSlot(slot.slotKey)]);
      throw err;
    }
    // «Свой бот»: раздел конструктора открыт сразу, примеров товаров ниши не нужно.
    if (choice.builder)
      await (
        await import("@/core/tenant/resolve.server")
      ).patchTenantSettings(id, {
        builder_on: true,
        builder_only: true,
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
    const { requireTenant, tenantContext } = await import("@/core/tenant/resolve.server");
    const newCtx = tenantContext(await requireTenant({ by: "id", value: id }));
    // Ограничиваем стартовый ИИ-лимит при саморегистрации и сохраняем язык админки.
    try {
      const { setSetting } = await import("@/core/settings/settings");
      const { AI_BALANCE_KEY } = await import("@/core/ai/balance");
      const { formatBalance } = await import("@/core/ai/pure");
      await setSetting(
        newCtx,
        AI_BALANCE_KEY,
        formatBalance({ usd: SELF_SIGNUP_AI_USD, low: false, empty: false }),
      );
      if (data.locale && data.locale !== "ru") {
        await setSetting(newCtx, "admin_locale", data.locale);
      }
    } catch (e) {
      console.error(`[signup] init settings for ${id}: ${e instanceof Error ? e.message : e}`);
    }
    // Оператору в Telegram: кто пришёл и откуда. Сама ничего не бросает и ждёт не дольше предела.
    await (
      await import("./signup-notify.server")
    ).notifySignup({
      botId: id,
      name: data.name.trim(),
      vertical: choice.vertical,
      contact,
      origin,
      trial,
    });
    // Приветствие в «Поддержке» админки: новичку есть куда написать за помощью. Сбой не ломает регистрацию.
    try {
      await (await import("@/app/operator/support.server")).welcomeNewSeller(id, data.locale);
    } catch (e) {
      console.error(`[signup] welcome for ${id}: ${e instanceof Error ? e.message : e}`);
    }
    // Магазин не пустой: 2–3 категории и скрытые примеры товаров ниши. Сбой
    // набора не ломает регистрацию — «Добавить примеры» остаётся на «Обзоре».
    try {
      if (!choice.builder) {
        const { applyNicheTemplate } = await import("@/core/templates/apply.server");
        await applyNicheTemplate(newCtx);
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
