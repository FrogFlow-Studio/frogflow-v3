import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { SHOP_SLUG_RE } from "@/core/tenant/slug";
import { shownError } from "@/lib/shown-error";
import type { Locale } from "@/core/i18n/locale";

/**
 * Вход покупателя на витрину через Telegram (виджет Telegram от бота
 * магазина, внутри Telegram — initData Mini App) и «Мои заказы» на сайте.
 * Только клиенты v2 с включённым оформлением на сайте и включённым входом.
 */
const slug = z.string().regex(SHOP_SLUG_RE);

async function shopT(ctx: { tenant: { settings: { default_locale?: Locale } } }) {
  const { storefrontT } = await import("@/app/i18n/storefront");
  return storefrontT(ctx.tenant.settings.default_locale ?? "ru");
}

/** Магазин, где вход через Telegram есть, или null. Клиент прежней платформы — null. */
async function loginCtx(s: string) {
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const { storefrontOpen } = await import("@/core/storefront/access");
  const t = await resolveTenant({ by: "slug", value: s });
  if (!t || !storefrontOpen(t, "web_checkout")) return null;
  const ctx = tenantContext(t);
  const { tgLoginAvailable } = await import("./tg-login.server");
  return (await tgLoginAvailable(ctx)) ? ctx : null;
}

async function buyerName(
  ctx: NonNullable<Awaited<ReturnType<typeof loginCtx>>>,
  telegramId: number,
) {
  const { getCustomer, userKey } = await import("@/core/customers/customers");
  const c = await getCustomer(ctx, userKey("telegram", telegramId));
  return (
    [c?.firstName, c?.lastName].filter(Boolean).join(" ") ||
    (c?.username ? `@${c.username}` : "Telegram")
  );
}

/** Есть ли кнопка входа, от какого бота, кто вошёл и есть ли у магазина баллы. */
export const tgLoginStateFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ slug }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await loginCtx(data.slug);
    if (!ctx) return { available: false as const, bot: null, me: null, points: false };
    const { buyerTelegramId } = await import("./tg-login.server");
    const tgId = await buyerTelegramId(ctx);
    return {
      available: true as const,
      bot: ctx.tenant.settings.telegram?.username ?? null,
      me: tgId === null ? null : { name: await buyerName(ctx, tgId) },
      // Баллы копятся только у покупателя из бота: подсказка «войдите ради баллов».
      points: ctx.tenant.modules.loyalty === true,
    };
  });

/** Поля виджета: только строки, их немного и они короткие. */
const widgetFields = z
  .record(z.string().regex(/^[a-z_]{1,32}$/), z.string().max(512))
  .refine((r) => Object.keys(r).length <= 16);

export const tgLoginFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        slug,
        widget: widgetFields.optional(),
        initData: z.string().min(1).max(8000).optional(),
      })
      .refine((v) => Boolean(v.widget) !== Boolean(v.initData))
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await loginCtx(data.slug);
    if (!ctx) throw notFound();
    const t = await shopT(ctx);
    const { clientIp } = await import("@/app/auth/login-guard.server");
    const { takeWeb } = await import("@/core/storefront/checkout-guard");
    if (!(await takeWeb(ctx, "tgLogin", clientIp() ?? "unknown")))
      throw shownError(t("error.tooManyRequests"));
    const token = ctx.secrets.telegramToken();
    // Внутри Telegram — та же проверка initData, что у Mini App.
    const { validateInitData } = await import("@/core/storefront/init-data");
    const { validateLoginWidget } = await import("@/core/storefront/tg-login");
    const v = data.widget
      ? validateLoginWidget(data.widget, token)
      : validateInitData(data.initData!, token);
    if (!v.ok) throw shownError(t(v.reason === "expired" ? "login.expired" : "login.failed"));
    const { upsertCustomer } = await import("@/core/customers/customers");
    await upsertCustomer(ctx, "telegram", v.user.id, {
      username: v.user.username,
      firstName: v.user.first_name,
      lastName: v.user.last_name,
      languageCode: v.user.language_code,
    });
    const { startBuyerSession } = await import("./tg-login.server");
    startBuyerSession(ctx, v.user.id);
    // Аккаунт площадки (В17): связываем профиль, если таблицы включены; вход в магазин от этого не зависит.
    const { rememberMarketBuyer } = await import("@/app/market/buyer.server");
    await rememberMarketBuyer(ctx, v.user.id, "telegram_login");
    return { name: await buyerName(ctx, v.user.id) };
  });

export const tgLogoutFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ slug }).parse(d))
  .handler(async ({ data }) => {
    const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
    const { servedHere } = await import("@/core/tenant/directory");
    const t = await resolveTenant({ by: "slug", value: data.slug });
    // Выйти можно и после того, как продавец выключил вход; клиента v1 не трогаем, магазин v4 — да.
    if (!t || !servedHere(t)) return { ok: true };
    const { endBuyerSession } = await import("./tg-login.server");
    endBuyerSession(tenantContext(t));
    return { ok: true };
  });

/**
 * «Мои заказы» на сайте для вошедшего покупателя: те же список и библиотека,
 * что в Mini App. Не вошёл — null. Страница заказа по-прежнему открывается
 * только по личной ссылке: список ссылок на неё не даёт.
 */
export const webMyOrdersFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ slug, libraryOffset: z.number().int().min(0).max(100_000).optional() }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await loginCtx(data.slug);
    if (!ctx) return null;
    const { buyerTelegramId } = await import("./tg-login.server");
    const tgId = await buyerTelegramId(ctx);
    if (tgId === null) return null;
    const { takeWeb } = await import("@/core/storefront/checkout-guard");
    if (!(await takeWeb(ctx, "myOrders", String(tgId))))
      throw shownError((await shopT(ctx))("error.tooManyRequests"));
    const { buyerOrders } = await import("./buyer-orders.server");
    return buyerOrders(ctx, tgId, data.libraryOffset ?? 0);
  });

/** Баллы и приглашения для вошедшего на сайте через Telegram; не вошёл — null. */
export const webMyRewardsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ slug }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await loginCtx(data.slug);
    if (!ctx) return null;
    const { buyerTelegramId } = await import("./tg-login.server");
    const tgId = await buyerTelegramId(ctx);
    if (tgId === null) return null;
    const { takeWeb } = await import("@/core/storefront/checkout-guard");
    if (!(await takeWeb(ctx, "myOrders", String(tgId))))
      throw shownError((await shopT(ctx))("error.tooManyRequests"));
    const { myRewards } = await import("@/core/storefront/my-rewards");
    return myRewards(ctx, tgId);
  });

/** «Повторить заказ» из списка «Мои заказы» на сайте — для вошедшего покупателя. */
export const webMyReorderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ slug, orderId: z.number().int().positive() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await loginCtx(data.slug);
    if (!ctx) throw notFound();
    const { buyerTelegramId } = await import("./tg-login.server");
    const tgId = await buyerTelegramId(ctx);
    if (tgId === null) throw notFound();
    const { takeWeb } = await import("@/core/storefront/checkout-guard");
    if (!(await takeWeb(ctx, "myOrders", String(tgId))))
      throw shownError((await shopT(ctx))("error.tooManyRequests"));
    const { planReorderForBuyer } = await import("@/core/storefront/reorder");
    const plan = await planReorderForBuyer(ctx, tgId, data.orderId);
    if (!plan) throw notFound();
    return plan;
  });

const orderRef = { slug, id: z.number().int().positive(), t: z.string().max(64) };

/**
 * Вошедший покупатель и заказ, владение которым он доказал подписанной
 * ссылкой. Почта заказа тут ни при чём: её никто не подтверждал.
 */
async function linkCtx(data: { slug: string; id: number; t: string }) {
  const ctx = await loginCtx(data.slug);
  if (!ctx) return null;
  const { env } = await import("@/config/env");
  const { verifyOrderAccess } = await import("@/core/storefront/web-order");
  if (!verifyOrderAccess(env().SESSION_SECRET, ctx.tenant.id, data.id, data.t)) throw notFound();
  const { buyerTelegramId } = await import("./tg-login.server");
  const tgId = await buyerTelegramId(ctx);
  if (tgId === null) return null;
  const { takeWeb } = await import("@/core/storefront/checkout-guard");
  if (!(await takeWeb(ctx, "myOrders", String(tgId))))
    throw shownError((await shopT(ctx))("error.tooManyRequests"));
  return { ctx, tgId };
}

/** Кнопка на странице заказа: «Привязать к моему Telegram» или «уже в ваших заказах». */
export const webOrderLinkStateFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object(orderRef).parse(d))
  .handler(async ({ data }) => {
    const l = await linkCtx(data);
    if (!l) return { state: null };
    const { webOrderLinkState } = await import("@/core/storefront/web-link");
    return { state: await webOrderLinkState(l.ctx, data.id, l.tgId) };
  });

/** Привязать заказ с сайта к вошедшему покупателю: только по подписанной ссылке заказа. */
export const linkWebOrderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object(orderRef).parse(d))
  .handler(async ({ data }) => {
    const l = await linkCtx(data);
    if (!l) throw notFound();
    const t = await shopT(l.ctx);
    const { linkWebOrder } = await import("@/core/storefront/web-link");
    const r = await linkWebOrder(l.ctx, data.id, l.tgId);
    if (r === "linked" || r === "already") return { ok: true as const };
    if (r === "taken") throw shownError(t("order.link.taken"));
    if (r === "full") throw shownError(t("order.link.full"));
    if (r === "busy") throw shownError(t("error.tooManyRequests"));
    throw notFound();
  });

/**
 * Избранное вошедшего покупателя: сложить с тем, что в браузере (`merge`), или
 * заменить после нажатия сердечка (`replace`). Не вошёл или нет покупателя
 * в магазине — null, избранное остаётся в браузере. Страница «Избранное» при
 * этом по-прежнему показывает только товары, которые магазин отдаёт.
 */
export const webFavoritesSyncFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        slug,
        ids: z.array(z.string().uuid()).max(100),
        mode: z.enum(["merge", "replace"]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await loginCtx(data.slug);
    if (!ctx) return null;
    const { buyerTelegramId } = await import("./tg-login.server");
    const tgId = await buyerTelegramId(ctx);
    if (tgId === null) return null;
    const { takeWeb } = await import("@/core/storefront/checkout-guard");
    if (!(await takeWeb(ctx, "favorites", String(tgId))))
      throw shownError((await shopT(ctx))("error.tooManyRequests"));
    const { syncServerFavorites } = await import("@/core/storefront/favorites-sync");
    return syncServerFavorites(ctx, tgId, data.ids, data.mode);
  });

const addressText = z.string().max(2000);

/**
 * Сохранённые адреса вошедшего покупателя (К5): список, добавить/изменить, удалить. Покупатель —
 * только из подписанной сессии витрины (core/storefront/addresses.server); не вошёл — «не найдено».
 */
async function addressBuyer(s: string) {
  const ctx = await loginCtx(s);
  if (!ctx) throw notFound();
  const { buyerTelegramId } = await import("./tg-login.server");
  const tgId = await buyerTelegramId(ctx);
  if (tgId === null) throw notFound();
  const { takeWeb } = await import("@/core/storefront/checkout-guard");
  if (!(await takeWeb(ctx, "myOrders", String(tgId))))
    throw shownError((await shopT(ctx))("error.tooManyRequests"));
  return { ctx, tgId };
}

export const webMyAddressesFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ slug }).parse(d))
  .handler(async ({ data }) => {
    const { ctx, tgId } = await addressBuyer(data.slug);
    const { listAddresses } = await import("@/core/storefront/addresses.server");
    const items = await listAddresses(ctx, tgId);
    if (!items) throw notFound();
    return { items };
  });

export const webAddressSaveFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        slug,
        text: addressText,
        id: z
          .string()
          .regex(/^[0-9a-f]{12}$/)
          .optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { ctx, tgId } = await addressBuyer(data.slug);
    const { saveAddress, updateAddress } = await import("@/core/storefront/addresses.server");
    const r = data.id
      ? await updateAddress(ctx, tgId, data.id, data.text)
      : await saveAddress(ctx, tgId, data.text);
    if (!r.ok && r.reason === "no_card") throw notFound();
    return r;
  });

export const webAddressDeleteFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ slug, id: z.string().regex(/^[0-9a-f]{12}$/) }).parse(d))
  .handler(async ({ data }) => {
    const { ctx, tgId } = await addressBuyer(data.slug);
    const { deleteAddress } = await import("@/core/storefront/addresses.server");
    const r = await deleteAddress(ctx, tgId, data.id);
    if (!r.ok && r.reason === "no_card") throw notFound();
    return r;
  });
