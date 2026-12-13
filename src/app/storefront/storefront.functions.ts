import { SHOP_SLUG_RE } from "@/core/tenant/slug";
import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { shownError } from "@/lib/shown-error";
import { laneOf } from "@/core/tenant/directory";
import type { Locale } from "@/core/i18n/locale";
import type { StorefrontPart } from "@/core/storefront/access";
import { CATALOG_SORTS } from "@/core/storefront/sort";

/**
 * Витрина и Mini App: публичные серверные функции. Арендатор — по slug из
 * адреса; ничего приватного не отдаём, всё под ключом арендатора.
 */
const slug = z.string().regex(SHOP_SLUG_RE);

/** Переводчик ошибок, которые покупатель увидит на витрине, — на языке магазина. */
async function shopT(ctx: { tenant: { settings: { default_locale?: Locale } } }) {
  const { storefrontT } = await import("@/app/i18n/storefront");
  return storefrontT(ctx.tenant.settings.default_locale ?? "ru");
}

async function shopCtx(s: string, part: StorefrontPart) {
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const { storefrontOpen } = await import("@/core/storefront/access");
  const t = await resolveTenant({ by: "slug", value: s });
  // Нет такого, клиент прежней платформы (его витрина живёт там) или без
  // оплаченного модуля — страница «Магазин не найден» с кодом 404, не 500.
  if (!t || !storefrontOpen(t, part)) throw notFound();
  return tenantContext(t);
}

export const storeInfoFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ slug }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "info");
    const { storeInfo } = await import("@/core/storefront/catalog");
    const { giftSaleOpen } = await import("@/core/discounts/gift-sale");
    const { storefrontOpen } = await import("@/core/storefront/access");
    const { webCheckoutSettings } = await import("@/core/storefront/web-order");
    const { shownOnMarketplace, marketplaceCity } = await import("@/core/marketplace/consent");
    const { parseTrust, TRUST_KEY } = await import("@/core/marketplace/trust");
    return {
      ...(await storeInfo(ctx)),
      /** Ссылка «Сертификат» в шапке: продажа сертификатов и оформление на сайте открыты. */
      giftSale:
        giftSaleOpen(ctx) &&
        storefrontOpen(ctx.tenant, "web_checkout") &&
        (await webCheckoutSettings(ctx)).enabled,
      /** Ссылка «Подобрать товар» на главной: модуль quiz включён и вопросы настроены. */
      quiz:
        storefrontOpen(ctx.tenant, "quiz") &&
        (await (await import("./quiz.server")).shopQuiz(ctx)).questions.length > 0,
      paused: ctx.tenant.status !== "active",
      /** Нижняя кнопка Telegram и сдвиг вкладок — только у магазина на v4. */
      v4Shop: laneOf(ctx.tenant.settings.served_by) === "v4",
      /** Магазин виден на площадке: у него есть плашка «Вы смотрите только магазин…» (П2). */
      onMarket: shownOnMarketplace(ctx.tenant),
      marketCity: marketplaceCity(ctx.tenant),
      /** Цифры доверия по настоящим заказам (П3): считает крон площадки; нет записи — плашка без них. */
      trust: shownOnMarketplace(ctx.tenant)
        ? parseTrust(await (await import("@/core/settings/settings")).getSetting(ctx, TRUST_KEY))
        : null,
      /** Язык витрины — язык магазина; покупатель может сменить его через `?lang=`. */
      locale: (ctx.tenant.settings.default_locale ?? "ru") as Locale,
    };
  });

export const storeCatalogFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({
        slug,
        q: z.string().max(80).optional(),
        category: z.string().uuid().optional(),
        sort: z.enum(CATALOG_SORTS).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "catalog");
    const { storeCatalog } = await import("@/core/storefront/catalog");
    return storeCatalog(ctx, { q: data.q, categoryId: data.category ?? null, sort: data.sort });
  });

export const storeProductFn = createServerFn({ method: "GET" })
  // id — номер товара или короткая ссылка страницы курса (/p/kurs, core/courses/landing).
  .validator((d: unknown) => z.object({ slug, id: z.string().min(1).max(64) }).parse(d))
  .handler(async ({ data }) => {
    // Каталог открыт (витрина или Mini App) — любой товар. Иначе у школы
    // (модуль courses) открыта только страница курса с включённой «Страницей
    // курса на сайте» (03.11.2026): это её лендинг, а корзины и каталога нет —
    // купить можно в Telegram.
    const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
    const { storefrontOpen } = await import("@/core/storefront/access");
    const t = await resolveTenant({ by: "slug", value: data.slug });
    if (!t) throw notFound();
    const catalog = storefrontOpen(t, "catalog");
    if (!catalog && !storefrontOpen(t, "course")) throw notFound();
    const ctx = tenantContext(t);
    const { storeProduct, storeRelated } = await import("@/core/storefront/catalog");
    const { isProductUuid } = await import("@/core/courses/landing");
    let id: string | null = data.id;
    if (!isProductUuid(id)) {
      const { productByShort } = await import("@/core/courses/landing.server");
      id = storefrontOpen(t, "course") ? await productByShort(ctx, id) : null;
      if (!id) throw notFound();
    }
    const product = await storeProduct(ctx, id);
    // Снятого или удалённого товара нет: честный 404 (StorePageMissing), не 500 —
    // иначе поиск считает старые ссылки «ложной 404» или сбоем сервера.
    if (!product) throw notFound();
    if (!catalog) {
      const { storeLanding } = await import("@/core/courses/landing.server");
      if (product.kind !== "digital" || !(await storeLanding(ctx, product.id))) throw notFound();
    }
    // «Похожие»: тема, затем ключевые слова, затем категория (core/storefront/related).
    const related = catalog ? await storeRelated(ctx, product) : [];
    // Пример цифрового товара (core/catalog/preview): публичные картинки.
    const { loadPreview } = await import("@/core/catalog/preview");
    const { imageUrl } = await import("@/core/catalog/catalog");
    const preview = (await loadPreview(ctx, product.id)).map((k) => imageUrl(ctx, k));
    // Курс (модуль courses): программа, поток, тарифы — как лендинг курса.
    const { coursePreview } = await import("@/core/courses/preview.server");
    const { servedByV4 } = await import("@/core/tenant/directory");
    const course =
      product.kind !== "digital"
        ? null
        : servedByV4(ctx.tenant)
          ? // Магазин на v4: программа и поток — из схемы v4, у курса v4 нет настроек v3.
            await (await import("@/core/storefront/v4-course")).v4CoursePreview(ctx, product.id)
          : await coursePreview(
              ctx,
              product.id,
              new Date(),
              // Файлы открытых уроков подписываются в момент перехода (core/courses/preview.server).
              (no, idx) => `/api/course-file/${data.slug}/${product.id}/${no}/${idx}`,
            );
    // Страница курса (core/courses/landing): блоки продавца; нет — товар как раньше.
    const { storeLanding } = await import("@/core/courses/landing.server");
    const landing = course ? await storeLanding(ctx, product.id) : null;
    // «Сообщить о поступлении»: ссылка в бота, только у товара без остатка (core/waitlist/link).
    const { waitlistLink } = await import("@/core/waitlist/link");
    const waitlistUrl = course
      ? null
      : waitlistLink(
          ctx.tenant.settings.telegram?.username,
          product,
          Boolean(ctx.tenant.modules.waitlist),
        );
    // «Пожаловаться на товар» только у магазина, который показывается на площадке:
    // жалобу принимает только площадка (core/marketplace/report.server).
    const { shownOnMarketplace } = await import("@/core/marketplace/consent");
    return {
      product,
      related,
      preview,
      course,
      landing,
      /** Корзина и каталог на сайте: нет — у школы без витрины покупают в Telegram. */
      cart: catalog,
      waitlistUrl,
      onMarket: shownOnMarketplace(ctx.tenant),
    };
  });

const items = z
  .array(
    z.object({
      product_id: z.string().uuid(),
      product_variant_id: z.string().uuid().nullable().optional(),
      quantity: z.number().int().min(1).max(99),
    }),
  )
  .min(1)
  .max(40);

/**
 * «С этим берут» для корзины витрины и Mini App: те же правила, что в боте
 * (core/upsell). Корзина живёт в браузере, поэтому товары корзины приходят
 * списком; ответ — публичные карточки товаров, как в каталоге.
 */
export const storeUpsellFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ slug, ids: z.array(z.string().uuid()).min(1).max(40) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "catalog");
    const { storeUpsell } = await import("@/core/storefront/catalog");
    return storeUpsell(ctx, [...new Set(data.ids)]);
  });

/**
 * Покупатель сайта добавил товар кнопкой из «С этим берут»: отметка для итогов допродажи.
 * Корзина живёт в браузере, поэтому функция только считает; отвечает, учтено ли.
 */
export const storeUpsellAddedFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ slug, productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "catalog");
    if (!ctx.tenant.modules.upsell) return { counted: false };
    const { recordWebEngage } = await import("@/core/automsg/engage");
    return { counted: await recordWebEngage(ctx, "upsell_add") };
  });

/** Корзина с сайта → ссылка в Telegram-бота, где продолжится оформление. */
export const createHandoffFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ slug, items }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "web_handoff");
    // Каждая ссылка — строка в базе: без счёта анонимный вызов засорил бы таблицу.
    const { clientIp } = await import("@/app/auth/login-guard.server");
    const { takeWeb } = await import("@/core/storefront/checkout-guard");
    if (!(await takeWeb(ctx, "handoff", clientIp() ?? "unknown")))
      throw shownError((await shopT(ctx))("error.tooManyRequests"));
    const { createHandoff, parseHandoffItems } = await import("@/core/storefront/handoff");
    const r = await createHandoff(ctx, parseHandoffItems(data.items));
    if (!r) throw shownError((await shopT(ctx))("error.noBot"));
    return { url: r.url };
  });

/**
 * Mini App: покупатель уже в Telegram, initData подписан токеном бота.
 * Позиции переносятся в его корзину напрямую, бот присылает корзину с
 * кнопкой «Оформить», Mini App закрывается.
 */
export const miniAppCheckoutFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ slug, initData: z.string().min(1).max(8000), items }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "mini_app");
    // Магазин на v4 оформляет в корзине Mini App (shopOrderFn): корзину v3 ему не пишем.
    if (laneOf(ctx.tenant.settings.served_by) === "v4")
      throw shownError((await shopT(ctx))("error.orderUnavailable"));
    const { validateInitData } = await import("@/core/storefront/init-data");
    const v = validateInitData(data.initData, ctx.secrets.telegramToken());
    if (!v.ok)
      throw shownError(
        (await shopT(ctx))(v.reason === "expired" ? "error.miniAppExpired" : "error.miniAppAuth"),
      );
    // Счёт — по подписанному id: чужой бюджет подделкой не выесть.
    const { takeMiniApp } = await import("@/core/storefront/rate-limit");
    if (!(await takeMiniApp(ctx, v.user.id, "checkout")))
      throw shownError((await shopT(ctx))("error.tooManyRequests"));
    const { isBlocked, upsertCustomer } = await import("@/core/customers/customers");
    // Заблокированному бот не отвечает — и корзину из Mini App ему не шлём.
    if (await isBlocked(ctx, v.user.id))
      throw shownError((await shopT(ctx))("error.orderUnavailable"));
    const { importItems, parseHandoffItems } = await import("@/core/storefront/handoff");
    const customer = await upsertCustomer(ctx, "telegram", v.user.id, {
      username: v.user.username,
      firstName: v.user.first_name,
      lastName: v.user.last_name,
      languageCode: v.user.language_code,
    });
    const imported = await importItems(ctx, customer, parseHandoffItems(data.items));
    if (imported === 0) throw shownError((await shopT(ctx))("error.nothingImported"));
    const { env } = await import("@/config/env");
    const { telegramApi } = await import("@/channels/telegram/api");
    const { sendCartMessage } = await import("@/channels/telegram/handle-update");
    await sendCartMessage(
      ctx,
      telegramApi(ctx.secrets.telegramToken(), env().TELEGRAM_API_BASE),
      customer,
    );
    return { ok: true, imported };
  });

/**
 * Mini App «Мои заказы» и библиотека материалов: покупатель подписан initData,
 * выданные позиции отдаются подписанными ссылками на 7 дней — то, что в v1
 * было отдельными экранами Mini App.
 */
export { LIBRARY_FILES } from "@/core/storefront/library";

export const miniAppOrdersFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        slug,
        initData: z.string().min(1).max(8000),
        libraryOffset: z.number().int().min(0).max(100_000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "mini_app");
    const t = await shopT(ctx);
    if (!ctx.tenant.telegramTokenEnc) throw shownError(t("error.noBot"));
    const { validateInitData } = await import("@/core/storefront/init-data");
    const v = validateInitData(data.initData, ctx.secrets.telegramToken());
    if (!v.ok)
      throw shownError(t(v.reason === "expired" ? "error.miniAppExpired" : "error.miniAppAuth"));
    const { takeMiniApp } = await import("@/core/storefront/rate-limit");
    if (!(await takeMiniApp(ctx, v.user.id, "orders")))
      throw shownError(t("error.tooManyRequests"));
    const { buyerOrders } = await import("./buyer-orders.server");
    return buyerOrders(ctx, v.user.id, data.libraryOffset ?? 0);
  });

/**
 * «Повторить заказ» в Mini App: те же товары в корзину витрины. Сервер лишь
 * считает план (что можно взять сегодня и что нет, core/storefront/reorder) —
 * корзина лежит в браузере покупателя. Свой заказ — по подписанному initData.
 */
export const miniAppReorderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({ slug, initData: z.string().min(1).max(8000), orderId: z.number().int().positive() })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "mini_app");
    const t = await shopT(ctx);
    if (!ctx.tenant.telegramTokenEnc) throw shownError(t("error.noBot"));
    const { validateInitData } = await import("@/core/storefront/init-data");
    const v = validateInitData(data.initData, ctx.secrets.telegramToken());
    if (!v.ok)
      throw shownError(t(v.reason === "expired" ? "error.miniAppExpired" : "error.miniAppAuth"));
    const { takeMiniApp } = await import("@/core/storefront/rate-limit");
    if (!(await takeMiniApp(ctx, v.user.id, "orders")))
      throw shownError(t("error.tooManyRequests"));
    const { buyerReorder } = await import("./buyer-orders.server");
    const plan = await buyerReorder(ctx, v.user.id, data.orderId);
    if (!plan) throw notFound();
    return plan;
  });

/** «Мои баллы и приглашения» в Mini App: баланс, уровень, личная ссылка и итоги приглашений. */
export const miniAppRewardsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ slug, initData: z.string().min(1).max(8000) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "mini_app");
    const t = await shopT(ctx);
    if (!ctx.tenant.telegramTokenEnc) throw shownError(t("error.noBot"));
    const { validateInitData } = await import("@/core/storefront/init-data");
    const v = validateInitData(data.initData, ctx.secrets.telegramToken());
    if (!v.ok)
      throw shownError(t(v.reason === "expired" ? "error.miniAppExpired" : "error.miniAppAuth"));
    const { takeMiniApp } = await import("@/core/storefront/rate-limit");
    if (!(await takeMiniApp(ctx, v.user.id, "orders")))
      throw shownError(t("error.tooManyRequests"));
    const { buyerRewards } = await import("./buyer-orders.server");
    return buyerRewards(ctx, v.user.id);
  });

/** Подпись initData и счётчик запросов — общий вход «Поддержки» Mini App. */
async function supportCtx(slugValue: string, initData: string, kind: "orders" | "ticket") {
  const ctx = await shopCtx(slugValue, "mini_app");
  const t = await shopT(ctx);
  // Модуль «Поддержка» не оплачен — для Mini App такого раздела нет.
  if (!ctx.tenant.modules.helpdesk) return null;
  if (!ctx.tenant.telegramTokenEnc) throw shownError(t("error.noBot"));
  const { validateInitData } = await import("@/core/storefront/init-data");
  const v = validateInitData(initData, ctx.secrets.telegramToken());
  if (!v.ok)
    throw shownError(t(v.reason === "expired" ? "error.miniAppExpired" : "error.miniAppAuth"));
  const { takeMiniApp } = await import("@/core/storefront/rate-limit");
  if (!(await takeMiniApp(ctx, v.user.id, kind))) throw shownError(t("error.tooManyRequests"));
  return { ctx, t, user: v.user };
}

/** «Поддержка» в Mini App: свои обращения (только по подписанному initData; на сайте без Telegram раздела нет). */
export const miniAppTicketsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ slug, initData: z.string().min(1).max(8000) }).parse(d))
  .handler(async ({ data }) => {
    const support = await supportCtx(data.slug, data.initData, "orders");
    // Без модуля «Поддержка» блока в Mini App нет: пустой ответ, не ошибка на странице заказов.
    if (!support) return { tickets: [], more: 0, canAppend: false };
    const { ctx, user } = support;
    const { buyerTickets } = await import("./buyer-orders.server");
    return buyerTickets(ctx, user.id);
  });

/** Дописать в своё открытое обращение из Mini App; продавцу уходит так же, как из бота. */
export const miniAppTicketAppendFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        slug,
        initData: z.string().min(1).max(8000),
        text: z.string().trim().min(1).max(1000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const support = await supportCtx(data.slug, data.initData, "ticket");
    if (!support) throw notFound();
    const { ctx, t, user } = support;
    // Магазин на v4: в обращение дописывают в чате бота (127), здесь его нет.
    if (laneOf(ctx.tenant.settings.served_by) === "v4") throw shownError(t("tickets.noOpen"));
    const { isBlocked } = await import("@/core/customers/customers");
    if (await isBlocked(ctx, user.id)) throw shownError(t("error.orderUnavailable"));
    const { openTicketFor, createTicket } = await import("@/core/helpdesk/tickets");
    if (!(await openTicketFor(ctx, user.id))) throw shownError(t("tickets.noOpen"));
    const who = user.first_name || (user.username ? `@${user.username}` : null);
    const { ticket } = await createTicket(ctx, {
      telegramId: user.id,
      customerName: who,
      platform: "telegram",
      subject: data.text,
    });
    if (ctx.tenant.modules.manager_chat) {
      const { recordMessage } = await import("@/core/chat/chat");
      await recordMessage(ctx, {
        telegramId: user.id,
        direction: "in",
        sender: "customer",
        text: data.text,
      });
    }
    const { notifyAdminsHtml } = await import("@/channels/telegram/notify");
    const { escapeHtml } = await import("@/channels/telegram/copy");
    const { noticeLocale, ticketNoticeText } = await import("@/core/helpdesk/seller-texts");
    await notifyAdminsHtml(
      ctx,
      ticketNoticeText(
        await noticeLocale(ctx),
        false,
        ticket.number,
        `👤 ${escapeHtml(who ?? String(user.id))}`,
        escapeHtml(data.text.slice(0, 1000)),
      ),
      { kind: "question" },
    ).catch(() => 0);
    return { ok: true, number: ticket.number };
  });

export const legalFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z.object({ slug, doc: z.enum(["offer", "privacy", "requisites", "about"]) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await shopCtx(data.slug, "legal");
    const { getSetting } = await import("@/core/settings/settings");
    const { storeInfo } = await import("@/core/storefront/catalog");
    const [text, info] = await Promise.all([getSetting(ctx, `legal_${data.doc}`), storeInfo(ctx)]);
    return { text, shop: info };
  });
