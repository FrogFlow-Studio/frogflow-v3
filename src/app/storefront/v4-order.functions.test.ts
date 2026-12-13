import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type FakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Tenant } from "@/core/tenant/types";

/**
 * Страница заказа сайта магазина v4 (v4WebOrderFn, v4WebProofFn): публичные
 * функции, docs/SECURITY-PUBLIC.md. Проверки доступа настоящие — витрина,
 * полоса v4, подпись ссылки (payPageToken) и счётчик takeWeb; подменены только
 * тенант, окружение и чтение заказа.
 */
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let parse: (d: unknown) => unknown = (d) => d;
    const b = {
      validator(v: (d: unknown) => unknown) {
        parse = v;
        return b;
      },
      handler(h: (a: { data: unknown }) => unknown) {
        return (a: { data: unknown }) => h({ data: parse(a.data) });
      },
    };
    return b;
  },
}));
const SECRET = "s".repeat(32);
vi.mock("@/config/env", () => ({ env: () => ({ SESSION_SECRET: SECRET }) }));

const V4 = "11111111-1111-4111-8111-111111111111";
const V3 = "22222222-2222-4222-8222-222222222222";
const ORDER = "33333333-3333-4333-8333-333333333333";
let db: FakeDb;

const tenant = (id: string, slug: string, served: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    name: "Магазин",
    archived: false,
    vertical: "shop",
    modules: { shop: true, web_storefront: true },
    settings: { slug, served_by: served },
    ...over,
  }) as unknown as Tenant;

const TENANTS: Record<string, Tenant | null> = {
  v4shop: tenant(V4, "v4shop", "v4"),
  v3shop: tenant(V3, "v3shop", "v2"),
  archived: tenant(V4, "archived", "v4", { archived: true }),
};
vi.mock("@/core/tenant/resolve.server", () => ({
  resolveTenant: async (l: { value: string }) => TENANTS[l.value] ?? null,
  tenantContext: (t: Tenant): TenantContext =>
    ({ tenant: t, db, timezone: "Asia/Almaty", appUrl: "https://x.test" }) as never,
}));
const v4OrderView = vi.fn(async (_ctx: unknown, id: string) => ({ id, status: "awaiting" }));
const v4OrderProof = vi.fn(
  async (
    _ctx: unknown,
    _id: string,
    _b: Uint8Array,
  ): Promise<{ ok: true } | { ok: false; reason: "closed" | "duplicate" | "failed" }> => ({
    ok: true,
  }),
);
vi.mock("./v4-order.server", () => ({
  v4OrderView: (ctx: unknown, id: string) => v4OrderView(ctx, id),
  v4OrderProof: (ctx: unknown, id: string, b: Uint8Array) => v4OrderProof(ctx, id, b),
}));

const fns = await import("./v4-order.functions");
const { payPageToken } = await import("@/v4/channels/pay-page");
const { isNotFound } = await import("@tanstack/react-router");

const good = payPageToken(SECRET, V4, ORDER);
const outcome = async (run: () => unknown): Promise<string> => {
  try {
    return `ok:${JSON.stringify(await run())}`;
  } catch (e) {
    return isNotFound(e) ? "notFound" : `error:${(e as Error).message}`;
  }
};
const order = (over: Record<string, unknown> = {}) =>
  outcome(() =>
    fns.v4WebOrderFn({ data: { slug: "v4shop", orderId: ORDER, t: good, ...over } } as never),
  );
const proof = (bytes: number, over: Record<string, unknown> = {}) =>
  outcome(() =>
    fns.v4WebProofFn({
      data: {
        slug: "v4shop",
        orderId: ORDER,
        t: good,
        data: Buffer.alloc(bytes, 7).toString("base64"),
        ...over,
      },
    } as never),
  );

beforeEach(() => {
  db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  v4OrderView.mockClear();
  v4OrderProof.mockClear();
});

describe("страница заказа сайта v4: доступ", () => {
  it("верная подпись магазина на v4 открывает заказ", async () => {
    expect(await order()).toBe(`ok:{"id":"${ORDER}","status":"awaiting"}`);
  });

  it("неверная, чужая и подделанная подпись — один и тот же 404, заказ не читается", async () => {
    const wrong = [
      "0".repeat(32),
      payPageToken(SECRET, V4, "44444444-4444-4444-8444-444444444444"),
      payPageToken(SECRET, V3, ORDER),
      payPageToken("другой секрет", V4, ORDER),
      good.slice(0, 31),
      good.toUpperCase(),
      "",
    ];
    for (const t of wrong) expect(await order({ t }), t).toBe("notFound");
    expect(v4OrderView).not.toHaveBeenCalled();
  });

  it("магазин на v3, архивный и несуществующий отвечают как несуществующий заказ", async () => {
    for (const slug of ["v3shop", "archived", "ghost"])
      expect(await order({ slug, t: good }), slug).toBe("notFound");
    // Подпись под магазин v3 тоже не открывает его через страницу v4.
    expect(await order({ slug: "v3shop", t: payPageToken(SECRET, V3, ORDER) })).toBe("notFound");
    expect(v4OrderView).not.toHaveBeenCalled();
  });

  it("перебор по верной подписи ограничен: после 30 запросов в минуту — отказ без данных", async () => {
    // Свой заказ: счётчики других проверок этого файла не мешают.
    const orderId = "55555555-5555-4555-8555-555555555555";
    const t = payPageToken(SECRET, V4, orderId);
    const results: string[] = [];
    for (let i = 0; i < 31; i++) results.push(await order({ orderId, t }));
    expect(results.slice(0, 30).every((r) => r.startsWith("ok:"))).toBe(true);
    expect(results[30]).toMatch(/^error:/);
    expect(results[30]).not.toContain("awaiting");
  });
});

describe("страница заказа сайта v4: чек", () => {
  it("чек по верной подписи уходит в книгу; пустой и слишком большой файл не доходят до неё", async () => {
    expect(await proof(1000)).toBe('ok:{"ok":true}');
    expect(v4OrderProof).toHaveBeenCalledTimes(1);
    expect(await proof(0)).toMatch(/^error:/);
    expect(await proof(fns.V4_PROOF_MAX_BYTES + 1)).toMatch(/^error:/);
    expect(v4OrderProof).toHaveBeenCalledTimes(1);
  });

  it("чек с неверной подписью и в магазин v3 — 404, файл не сохраняется", async () => {
    expect(await proof(1000, { t: "0".repeat(32) })).toBe("notFound");
    expect(await proof(1000, { slug: "v3shop" })).toBe("notFound");
    expect(v4OrderProof).not.toHaveBeenCalled();
  });

  it("повтор чека и закрытый заказ — понятный отказ, не «оплачено»", async () => {
    v4OrderProof.mockResolvedValueOnce({ ok: false, reason: "duplicate" });
    expect(await proof(1000)).toMatch(/^error:/);
    v4OrderProof.mockResolvedValueOnce({ ok: false, reason: "closed" });
    expect(await proof(1000)).toMatch(/^error:/);
  });

  it("чеков с одной ссылки не больше пяти за 10 минут", async () => {
    const orderId = "66666666-6666-4666-8666-666666666666";
    const t = payPageToken(SECRET, V4, orderId);
    const results: string[] = [];
    for (let i = 0; i < 6; i++) results.push(await proof(1000, { orderId, t }));
    expect(results.slice(0, 5).every((r) => r.startsWith("ok:"))).toBe(true);
    expect(results[5]).toMatch(/^error:/);
    expect(v4OrderProof).toHaveBeenCalledTimes(5);
  });
});
