import { describe, expect, it, vi } from "vitest";

/**
 * Магазин переехал на v4, а покупатель оплачивает заказ v3, открытый до
 * переезда: уведомление шлюза уходит по пути v3 (а не 404 и не «200 без
 * записи»), иначе деньги не дойдут до заказа (разбор 06.12, дыра 9).
 */

const BOT = "11111111-2222-3333-4444-555555555555";
let v4Answer: Response | "legacy" = "legacy";
let v3Reached = 0;

vi.mock("@/lib/preview", () => ({ previewWebhookResponse: () => null }));
vi.mock("@/core/tenant/resolve.server", () => ({
  resolveTenant: async () => ({ id: BOT, settings: { served_by: "v4" } }),
  tenantContext: (t: unknown) => ({ tenant: t }),
}));
vi.mock("@/v4/channels/gateway.server", () => ({
  handleV4Gateway: async (_k: string, req: Request) => {
    await req.text(); // v4 читает тело — копия для v3 должна остаться целой
    return v4Answer;
  },
}));
vi.mock("@/core/payments/payment", () => ({
  prodamusFor: async () => {
    v3Reached++;
    return { ready: false };
  },
  kaspiApipayFor: async () => {
    v3Reached++;
    return { ready: false };
  },
}));

const post = async (route: string, kind: string) => {
  const mod = (await import(`@/routes/api/${route}.ts`)) as {
    Route: { options: { server: { handlers: { POST: (a: unknown) => Promise<Response> } } } };
  };
  return mod.Route.options.server.handlers.POST({
    request: new Request(`http://x/api/${kind}/${BOT}`, { method: "POST", body: "order_num=273" }),
    params: { botId: BOT },
  });
};

describe("оплата старого заказа v3 у магазина на v4", () => {
  for (const [route, kind, disabled] of [
    ["prodamus.$botId", "prodamus", "prodamus disabled"],
    ["kaspi.$botId", "kaspi", "kaspi disabled"],
  ] as const)
    it(`${kind}: не заказ v4 — путь v3 (не 404)`, async () => {
      v4Answer = "legacy";
      v3Reached = 0;
      const res = await post(route, kind);
      expect(v3Reached).toBe(1);
      expect(res.status).toBe(403);
      expect(await res.text()).toBe(disabled);
    });

  it("заказ v4 — ответ книги v4, путь v3 не трогаем", async () => {
    v4Answer = new Response("success");
    v3Reached = 0;
    const res = await post("prodamus.$botId", "prodamus");
    expect(await res.text()).toBe("success");
    expect(v3Reached).toBe(0);
  });
});
