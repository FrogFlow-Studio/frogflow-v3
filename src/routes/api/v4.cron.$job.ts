import { withNoStore } from "@/app/cache-policy";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "@/config/env";
import { isCronAuthorized } from "@/lib/cron-auth";
import { previewWebhookResponse } from "@/lib/preview";
import { reportError } from "@/lib/errors";
import { isV4CronJob } from "@/v4/jobs/cron.server";

/**
 * Крон v4: /api/v4/cron/tick | jobs | notify-now | notify-digest | vip-count | morning. Только
 * магазины с served_by = "v4" (app/v4/cron.server). Стоит в расписании; без
 * магазинов v4 в базу не ходит. Запуск с магазинами (и любой сбой) пишется в
 * журнал кронов оператора под именем `v4-<задание>`.
 */
export const Route = createFileRoute("/api/v4/cron/$job")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        if (!isCronAuthorized(request, env().CRON_SECRET))
          return withNoStore(new Response("unauthorized", { status: 401 }));
        const preview = previewWebhookResponse();
        if (preview) return preview;
        if (!isV4CronJob(params.job))
          return withNoStore(new Response("not found", { status: 404 }));
        const startedAt = Date.now();
        const { recordCronRun, summarizeResults } =
          await import("@/app/operator/cron-status.server");
        const record = (ok: boolean, results: Record<string, unknown>, error: string | null) =>
          recordCronRun(`v4-${params.job}`, {
            at: new Date().toISOString(),
            ok,
            durationMs: Date.now() - startedAt,
            tenants: Number(results.shops ?? 0),
            summary: summarizeResults(results),
            error,
          }).catch(() => undefined);
        try {
          const { runV4CronJob } = await import("@/app/v4/cron.server");
          const results = await runV4CronJob(params.job);
          if (Number(results.shops ?? 0) > 0) await record(true, results, null);
          return withNoStore(Response.json({ job: `v4:${params.job}`, results }));
        } catch (e) {
          await record(false, {}, e instanceof Error ? e.message : String(e));
          await reportError(e, { where: `cron:v4:${params.job}` });
          return withNoStore(new Response("error", { status: 500 }));
        }
      },
    },
  },
});
