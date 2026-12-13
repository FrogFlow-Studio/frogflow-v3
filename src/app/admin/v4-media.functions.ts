import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Файлы, фото и курс товара v4 (079). Смотреть — вся команда, менять —
 * менеджер и выше, как цену товара (v4SaveProductFn).
 */

const key = z.string().trim().min(3).max(512);
const lang = z.enum(["ru", "kk", "en", "uz"]).nullable();

export const v4ProductFilesFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4ProductFiles } = await import("./v4-media.server");
    return loadV4ProductFiles(ctx, data.productId);
  });

export const v4AddProductFileFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        key,
        fileName: z.string().trim().min(1).max(200),
        fileBytes: z.number().int().min(0).nullable(),
        language: lang,
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { addV4ProductFile } = await import("./v4-media.server");
    return addV4ProductFile(ctx, data);
  });

export const v4RemoveProductFileFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ fileId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { removeV4ProductFile } = await import("./v4-media.server");
    return removeV4ProductFile(ctx, data.fileId);
  });

export const v4ProductPhotosFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4ProductPhotos } = await import("./v4-media.server");
    return loadV4ProductPhotos(ctx, data.productId);
  });

export const v4SetProductPhotosFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ productId: z.string().uuid(), keys: z.array(key).max(10) }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { setV4ProductPhotos } = await import("./v4-media.server");
    return setV4ProductPhotos(ctx, data);
  });

/** Видео-кружок товара (139): Telegram показывает его под карточкой товара. */
export const v4ProductCircleFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4ProductCircle } = await import("./v4-media.server");
    return loadV4ProductCircle(ctx, data.productId);
  });

export const v4SetProductCircleFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ productId: z.string().uuid(), key: key.nullable() }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { setV4ProductCircle } = await import("./v4-media.server");
    return setV4ProductCircle(ctx, data);
  });

export const v4RatesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { loadV4Rates } = await import("./v4-media.server");
  return loadV4Rates(ctx);
});

export const v4SaveRateFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        currency: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{3}$/),
        unitsPerBase: z.number().positive().lt(1_000_000_000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { saveV4Rate } = await import("./v4-media.server");
    return saveV4Rate(ctx, data);
  });

/** Цены товара в других валютах (094, разбор 22.16): смотреть — команда. */
export const v4CurrencyPricesFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
    const { loadV4CurrencyPrices } = await import("./v4-media.server");
    return loadV4CurrencyPrices(ctx, data.productId);
  });

/** Своя цена в валюте; amountMinor = null — снова по курсу. Менеджер и выше. */
export const v4SaveCurrencyPriceFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        currency: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{3}$/),
        amountMinor: z.number().int().min(0).max(100_000_000_000).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { saveV4CurrencyPrice } = await import("./v4-media.server");
    return saveV4CurrencyPrice(ctx, data);
  });
