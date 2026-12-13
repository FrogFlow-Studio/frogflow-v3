import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Разделы каталога v4 (153). Правка — менеджер и выше, как карточка товара. */
const uuid = z.string().uuid();

export const v4CategoriesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { loadV4Categories } = await import("./v4-categories.server");
  return loadV4Categories(ctx);
});

export const v4SaveCategoryFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        id: uuid.optional(),
        name: z.string().trim().min(1).max(80),
        parentId: uuid.nullable().optional(),
        sortOrder: z.number().int().min(0).max(100_000).optional(),
        visible: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { saveV4Category } = await import("./v4-categories.server");
    return saveV4Category(ctx, data);
  });

export const v4DeleteCategoryFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { deleteV4Category } = await import("./v4-categories.server");
    return { ok: await deleteV4Category(ctx, data.id) };
  });

export const v4SetCategoryProductsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ categoryId: uuid, productIds: z.array(uuid).max(5000) }).parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { setV4CategoryProducts } = await import("./v4-categories.server");
    return setV4CategoryProducts(ctx, data);
  });
