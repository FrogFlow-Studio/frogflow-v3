import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * «Сегодня (v4)» в панели продавца: дела магазина в схеме v4 и кнопки по ним.
 * Ничего не переключает: магазин, которого нет в v4, видит пояснение, а не
 * данные. Смотреть может вся команда, нажимать кнопки — менеджер и выше.
 */
const lang = z.enum(["ru", "kk", "en", "uz"]);

export const v4TodayFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ lang }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4Today } = await import("./v4-today.server");
    return loadV4Today(ctx, data.lang);
  });

export const v4CaseActionFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        caseId: z.string().uuid(),
        action: z.enum([
          "receipt_accept",
          "receipt_reject",
          "return_to_bot",
          "close_case",
          "retry_delivery",
        ]),
        reason: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { runV4CaseAction } = await import("./v4-today.server");
    return runV4CaseAction(ctx, { ...data, by });
  });

/** Файл чека дела (14.7): ссылка на 10 минут. Смотреть чек может вся команда магазина. */
export const v4ReceiptLinkFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ receiptId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { v4ReceiptLink } = await import("./v4-today.server");
    return { url: await v4ReceiptLink(ctx, data.receiptId) };
  });

const fulfillStep = z.enum(["accepted", "working", "ready", "handed"]);

export const v4AdvanceFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ orderId: z.string().uuid(), step: fulfillStep.optional() }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { advanceV4Order } = await import("./v4-today.server");
    return advanceV4Order(ctx, {
      orderId: data.orderId,
      by,
      ...(data.step ? { step: data.step } : {}),
    });
  });

/** Массовое «следующий шаг выдачи» для выбранных заказов (до 100), менеджер и выше. */
export const v4BulkAdvanceFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        items: z
          .array(z.object({ orderId: z.string().uuid(), step: fulfillStep }))
          .min(1)
          .max(100),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { bulkAdvanceV4 } = await import("./v4-today.server");
    return bulkAdvanceV4(ctx, { items: data.items, by });
  });

export const v4TrackFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ orderId: z.string().uuid(), text: z.string().trim().min(1).max(300) }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { setV4Tracking } = await import("./v4-today.server");
    return setV4Tracking(ctx, { ...data, by });
  });

/** Фото упаковки покупателю (138): файл уже в хранилище магазина, здесь ключ. */
export const v4OrderPhotoFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ orderId: z.string().uuid(), key: z.string().min(1).max(600) }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { sendV4OrderPhoto } = await import("./v4-today.server");
    return sendV4OrderPhoto(ctx, data);
  });

/** Передать заказ курьеру (130, модуль courier): служба, ссылка https, телефон. */
export const v4CourierFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        orderId: z.string().uuid(),
        provider: z.enum(["yandex", "indrive", "own", "other"]),
        url: z.string().trim().max(500).optional(),
        phone: z.string().trim().max(40).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminModule("courier", "manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { setV4Courier } = await import("./v4-today.server");
    return setV4Courier(ctx, { ...data, by });
  });

const productKind = z.enum(["file", "club", "gift"]);
const payKind = z.enum([
  "transfer",
  "prodamus",
  "apipay",
  "robokassa",
  "stripe",
  "kaspi",
  "nowpayments",
]);

export const v4SaveProductFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        title: z.string().trim().min(1).max(200),
        kind: productKind,
        priceMinor: z.number().int().min(0).max(1_000_000_000),
        description: z.string().trim().max(4000).optional(),
        productId: z.string().uuid().optional(),
        trackStock: z.boolean().optional(),
        physical: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { saveV4Product } = await import("./v4-today.server");
    return saveV4Product(ctx, data);
  });

export const v4StocktakeFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        target: z.number().int().min(0).max(1_000_000),
        externalRef: z.string().trim().min(1).max(80),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { stocktakeV4 } = await import("./v4-today.server");
    return stocktakeV4(ctx, { ...data, by });
  });

/** Предзаказ товара со складом (106): включить с датой отправки или без, выключить. */
export const v4SetPreorderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        on: z.boolean(),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { setPreorderV4 } = await import("./v4-today.server");
    return setPreorderV4(ctx, data);
  });

export const v4AddLessonFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ productId: z.string().uuid(), title: z.string().trim().min(1).max(200) }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { addV4Lesson } = await import("./v4-today.server");
    return addV4Lesson(ctx, data);
  });

export const v4SaveMethodFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        kind: payKind,
        country: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{2}$/)
          .nullable(),
        currency: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{3}$/),
        details: z.string().trim().max(2000),
        methodId: z.string().uuid().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    // Реквизиты решают, куда идут деньги покупателей: только владелец, как в v3.
    const ctx = await guards.requireAdminRole("owner", { v4: true });
    const { saveV4Method } = await import("./v4-today.server");
    return saveV4Method(ctx, data);
  });

/** Одна строка дела с панели. Повтор той же строки второе дело не открывает. */
export const v4NoteFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ line: z.string().trim().min(1).max(500) }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { noteV4Case } = await import("./v4-today.server");
    return noteV4Case(ctx, { line: data.line, by: `panel:${by}` });
  });

export const v4ReplyFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ caseId: z.string().uuid(), text: z.string().trim().min(1).max(4000) }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { replyV4Case } = await import("./v4-today.server");
    return replyV4Case(ctx, { ...data, by });
  });

/** «Отправить товар в чат» (058): покупателю разговора — карточка товара с «Купить». */
export const v4OfferToCaseFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        caseId: z.string().uuid(),
        productId: z.string().uuid(),
        ref: z.string().trim().min(8).max(80),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { offerV4Case } = await import("./v4-today.server");
    return offerV4Case(ctx, data);
  });

/** Приход, списание или инвентаризация. Себестоимость форма не принимает. */
export const v4StockFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        reason: z.enum(["receipt", "writeoff", "stocktake"]),
        qty: z.number().int().positive().max(100000),
        ref: z.string().trim().min(8).max(80),
        lang,
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const by = await guards.adminActor({ v4: true });
    const { moveV4Stock } = await import("./v4-today.server");
    return moveV4Stock(ctx, { ...data, by: `seller:${by}` });
  });
