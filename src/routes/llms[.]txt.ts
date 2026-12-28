import { createFileRoute } from "@tanstack/react-router";

/** /llms.txt: карта платформы для ИИ-поисковиков (app/landing/llms). Только на общем адресе. */
export const Route = createFileRoute("/llms.txt")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { llmsResponse } = await import("@/app/storefront/sitemap.server");
        return llmsResponse(request);
      },
    },
  },
});
