import { createFileRoute } from "@tanstack/react-router";

/**
 * Выгрузка v4 в Excel (CSV с BOM и «;») из сессии продавца: заказы за период и
 * покупатели, каталог (152). Как выгрузка v3 (export.$kind): модуль excel_export и роль не ниже
 * менеджера — в файле имена и контакты покупателей. Схема v4 не открыта — 409.
 */
export const Route = createFileRoute("/api/admin/v4-export/$kind")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        if (params.kind !== "orders" && params.kind !== "buyers" && params.kind !== "products")
          return new Response("not found", { status: 404 });
        const { requireAdmin, requireAdminModule } = await import("@/app/auth/guards.server");
        const { CONTACTS_MIN_ROLE } = await import("@/core/export/export");
        let ctx;
        try {
          // { v4: true }: без него магазин на v4 (единственный, для кого эта
          // выгрузка) получал отказ «раздел ещё не открыт» — 403.
          // Каталог (152) — как у v3: любой продавец, это его данные для импорта обратно.
          ctx =
            params.kind === "products"
              ? await requireAdmin({ v4: true })
              : await requireAdminModule("excel_export", CONTACTS_MIN_ROLE, { v4: true });
        } catch (e) {
          const { isUserError } = await import("@/core/i18n/user-error");
          return isUserError(e)
            ? new Response("forbidden", { status: 403 })
            : new Response("unauthorized", { status: 401 });
        }
        const url = new URL(request.url);
        const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
        const q = url.searchParams.get("lang");
        const lang =
          q === "ru" || q === "kk" || q === "en" || q === "uz"
            ? q
            : (ctx.tenant.settings.default_locale ?? "ru");
        const [{ v4DbOf }, { v4OrdersCsv, v4BuyersCsv }, { shopReady }] = await Promise.all([
          import("@/v4/core/db"),
          import("@/app/admin/v4-export.server"),
          import("@/v4/screens/actions"),
        ]);
        const db = v4DbOf(ctx);
        try {
          if (!(await shopReady(db, ctx.tenant.id)))
            return new Response("v4 shop not found", { status: 409 });
        } catch (e) {
          if (e instanceof Error && /schema must be one of|PGRST106/i.test(e.message))
            return new Response("v4 not connected", { status: 409 });
          throw e;
        }
        const base = { botId: ctx.tenant.id, tz: ctx.timezone, lang };
        let result: { csv: string; count: number };
        let name: string;
        if (params.kind === "products") {
          const { v4ProductsCsv } = await import("@/app/admin/v4-import.server");
          result = await v4ProductsCsv(db, ctx.tenant.id);
          name = "products-v4.csv";
        } else if (params.kind === "orders") {
          const from = day(url.searchParams.get("from"));
          const to = day(url.searchParams.get("to"));
          result = await v4OrdersCsv(db, { ...base, from, to });
          name = `orders-v4${from ? `-${from}` : ""}${to ? `-${to}` : ""}.csv`;
        } else {
          result = await v4BuyersCsv(db, base);
          name = "buyers-v4.csv";
        }
        return new Response(result.csv, {
          headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": `attachment; filename="${name}"`,
            "x-row-count": String(result.count),
            "cache-control": "no-store",
          },
        });
      },
    },
  },
});
