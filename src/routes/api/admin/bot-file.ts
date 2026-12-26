import { createFileRoute } from "@tanstack/react-router";

/** Чем показать файл клиента прямо в переписке. Всё прочее браузер только скачивает. */
const INLINE: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  oga: "audio/ogg",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
};

/**
 * Файл, который клиент прислал «Своему боту»: номер строки переписки → содержимое из Telegram.
 * Доступ как у переписки: сессия менеджера и выше, строка своего магазина.
 */
export const Route = createFileRoute("/api/admin/bot-file")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const line = Number(new URL(request.url).searchParams.get("line"));
        if (!Number.isSafeInteger(line) || line < 1)
          return new Response("not found", { status: 404 });
        const { requireAdminRole } = await import("@/app/auth/guards.server");
        const { isUserError } = await import("@/core/i18n/user-error");
        let ctx;
        try {
          ctx = await requireAdminRole("manager");
        } catch (e) {
          return isUserError(e)
            ? new Response("forbidden", { status: 403 })
            : new Response("unauthorized", { status: 401 });
        }
        try {
          const { clientFile } = await import("@/app/admin/builder-clients.server");
          const file = await clientFile(ctx, line);
          if (!file) return new Response("not found", { status: 404 });
          const type = INLINE[file.ext];
          return new Response(file.body, {
            headers: {
              "content-type": type ?? "application/octet-stream",
              "content-disposition": `${type ? "inline" : "attachment"}; filename="file-${line}.${file.ext}"`,
              "x-content-type-options": "nosniff",
              "content-security-policy": "default-src 'none'; sandbox",
              "cache-control": "private, max-age=3600",
            },
          });
        } catch (e) {
          if (isUserError(e)) return new Response("forbidden", { status: 403 });
          const { reportError } = await import("@/lib/errors");
          await reportError(e, { where: "api.admin.bot-file", botId: ctx.tenant.id });
          return new Response("error", { status: 502 });
        }
      },
    },
  },
});
