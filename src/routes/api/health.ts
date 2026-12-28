import { withNoStore } from "@/app/cache-policy";
import { createFileRoute } from "@tanstack/react-router";
import { env, envPresence } from "@/config/env";
import { envReport } from "@/lib/env-report";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const report = envReport(envPresence());
        // Без обязательной переменной env() бросает: отчёт всё равно отдаём.
        let e: ReturnType<typeof env> | undefined;
        try {
          e = env();
        } catch {
          e = undefined;
        }
        const { isCronAuthorized } = await import("@/lib/cron-auth");
        const { requireOperator } = await import("@/app/auth/guards.server");
        const authorized =
          (Boolean(e?.CRON_SECRET) && isCronAuthorized(request, e!.CRON_SECRET)) ||
          (await requireOperator().then(
            () => true,
            () => false,
          ));

        const { tenantDirectory } = await import("@/core/tenant/resolve.server");
        let tenants = -1;
        let dbError: string | undefined;
        try {
          tenants = (await tenantDirectory()).filter((t) => t.settings.served_by === "v2").length;
        } catch (err) {
          dbError = err instanceof Error ? err.message : String(err);
        }

        const ok = !dbError && report.ok;
        // Публично — только статус живости. Детали сборки, env и хранилища — только оператору/крону.
        if (!authorized) {
          return withNoStore(Response.json({ ok }));
        }

        let storage: Record<string, unknown> | undefined;
        try {
          const { serviceDb } = await import("@/core/db/client.server");
          const { data: bData, error: bErr } = await serviceDb().storage.getBucket("product-files");
          storage = {
            productFiles: bData ?? null,
            ...(bErr ? { bucketError: bErr.message } : {}),
          };
        } catch (err) {
          storage = { error: err instanceof Error ? err.message : String(err) };
        }

        return withNoStore(
          Response.json({
            ok,
            version: 3,
            commit: e?.VERCEL_GIT_COMMIT_SHA ?? null,
            branch: e?.VERCEL_GIT_COMMIT_REF ?? null,
            env: e?.VERCEL_ENV ?? "local",
            envReport: report,
            tenantsOnV2: tenants,
            storage,
            ...(dbError ? { dbError } : {}),
          }),
        );
      },
    },
  },
});
