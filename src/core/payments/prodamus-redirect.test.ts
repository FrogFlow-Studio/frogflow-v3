import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import { setEnvForTests } from "@/config/env";

/**
 * AATeach #4361 и #4395, 08.12: Instagram дописал к ссылке Продамуса
 * `&fbclid=…`, и форма ответила «Ошибка подписи передаваемых данных»; та же
 * ссылка без fbclid открывалась с суммой 1002 ₸. Бот в Instagram даёт наш
 * адрес /api/pay/<магазин>/<заказ>: хвост отбрасывается, браузер уходит на
 * чистую подписанную ссылку.
 */
const SHOP = "0bac1f86-5231-4e57-838d-2faa44d427e7";
let tenant: Record<string, unknown> | null;
let db: ReturnType<typeof fakeDb>;

vi.mock("@/core/tenant/resolve.server", () => ({
  resolveTenant: async (l: { value: string }) => (tenant && l.value === SHOP ? tenant : null),
  tenantContext: (t: { id: string }) => ({ tenant: t, db, appUrl: "https://www.frogflow.tech" }),
}));

const { Route } = await import("@/routes/api/pay.$botId.$orderId");
const { prodamusRedirectUrl } = await import("./prodamus-redirect");
const { prodamusSign } = await import("./prodamus");
type Get = (a: {
  request: Request;
  params: { botId: string; orderId: string };
}) => Promise<Response>;
const GET = (Route.options as unknown as { server: { handlers: { GET: Get } } }).server.handlers
  .GET;
const open = (url: string) => {
  const u = new URL(url);
  const [, , , botId, orderId] = u.pathname.split("/");
  return GET({ request: new Request(url), params: { botId: botId!, orderId: orderId! } });
};
const ctx = () =>
  ({ tenant, db, appUrl: "https://www.frogflow.tech" }) as unknown as Parameters<
    typeof prodamusRedirectUrl
  >[0];

beforeEach(() => {
  setEnvForTests({});
  tenant = {
    id: SHOP,
    archived: false,
    settings: { served_by: "v2" },
    modules: { prodamus: true },
  };
  db = fakeDb();
  db.tables.app_settings = [
    ["prodamus_enabled", "true"],
    ["prodamus_form_url", "https://aa-teach.proeducation.kz/"],
    ["prodamus_secret_key", "k".repeat(64)],
    ["prodamus_currency", "RUB"],
    ["prodamus_rate", "3.75"],
    ["prodamus_item_name", "true"],
    ["prodamus_ru_only", "true"],
  ].map(([key, value]) => ({ bot_id: SHOP, key, value }));
  db.tables.orders = [
    {
      id: 7442,
      bot_id: SHOP,
      display_no: 4395,
      order_no: 4395,
      status: "awaiting_payment",
      total: 267,
      currency: "RUB",
      country_code: "RU",
      fulfillment_kind: "digital",
      customer_email: null,
    },
  ];
  db.tables.order_items = [
    { id: "i1", order_id: 7442, name_snapshot: "573. Новогодний фотостенд", quantity: 1 },
  ];
});

describe("переход на форму Продамуса из Instagram", () => {
  it("ссылка с хвостом fbclid ведёт на чистую подписанную форму с суммой", async () => {
    const ours = await prodamusRedirectUrl(ctx(), 7442);
    expect(ours).toMatch(
      /^https:\/\/www\.frogflow\.tech\/api\/pay\/0bac1f86-[^/]+\/7442\?t=[0-9a-f]{32}$/,
    );
    // Так её открывает покупательница: Instagram дописал fbclid.
    const res = await open(`${ours}&fbclid=PAT01DUAWEvldleHRuA2FlbQIxMABwZG9m`);
    expect(res.status).toBe(302);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const to = new URL(res.headers.get("location")!);
    expect(to.origin).toBe("https://aa-teach.proeducation.kz");
    const q = to.searchParams;
    expect(q.has("fbclid")).toBe(false);
    expect(q.get("products[0][name]")).toBe("573 Новогодний фотостенд Заказ №4395");
    expect(q.get("products[0][price]")).toBe("1002.00");
    expect(q.get("currency")).toBe("kzt");
    expect(q.get("order_id")).toMatch(/^7442-100200-[0-9a-f]{16}$/);
    // Подпись сходится с тем, что увидит форма.
    const data: Record<string, unknown> = {};
    const products: Record<string, string> = {};
    for (const [k, v] of q) {
      const m = /^products\[0\]\[(\w+)\]$/.exec(k);
      if (m) products[m[1]!] = v;
      else if (k !== "signature") data[k] = v;
    }
    data.products = [products];
    expect(q.get("signature")).toBe(prodamusSign(data, "k".repeat(64)));
  });

  it("оплаченный заказ — 410 с текстом на 4 языках, не форма", async () => {
    const ours = await prodamusRedirectUrl(ctx(), 7442);
    db.tables.orders![0]!.status = "awaiting_confirmation";
    const res = await open(ours);
    expect(res.status).toBe(410);
    const text = await res.text();
    expect(text).toContain("Вернитесь в чат");
    expect(text).toContain("shop chat");
  });

  it("без подписи, с чужой подписью или чужим заказом — 404", async () => {
    const ours = await prodamusRedirectUrl(ctx(), 7442);
    expect((await open(ours.replace(/t=.*/, "t="))).status).toBe(404);
    expect((await open(ours.replace("/7442?", "/7443?"))).status).toBe(404);
    expect((await open(ours.replace(/t=[0-9a-f]/, "t=z"))).status).toBe(404);
  });

  it("клиент прежней платформы и архивный магазин невидимы", async () => {
    const ours = await prodamusRedirectUrl(ctx(), 7442);
    tenant = { ...tenant!, settings: { served_by: "v1" } };
    expect((await open(ours)).status).toBe(404);
    tenant = { ...tenant!, archived: true, settings: { served_by: "v2" } };
    expect((await open(ours)).status).toBe(404);
  });
});
