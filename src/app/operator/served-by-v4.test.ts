import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Магазин на v4 снимается с v4 только откатом из пульта переезда: тот сверяет
 * открытые заказы v4. Ручной флаг (одиночный, массовый, API оператора) магазин
 * v4 не трогает, и в список кандидатов на переезд v1 → v2 он не попадает
 * (разбор v4, п. 24.4).
 */
type T = {
  id: string;
  name: string;
  archived?: boolean;
  modules: Record<string, boolean>;
  settings: Record<string, unknown>;
};
let tenants: T[];
const patches: Array<Record<string, unknown>> = [];

vi.mock("./migration.server", () => ({ preflight: async () => ({ ready: true, checks: [] }) }));
vi.mock("./client-log.server", () => ({ logEvent: async () => {} }));
vi.mock("@/core/tenant/resolve.server", () => ({
  requireTenant: async ({ value }: { value: string }) => tenants.find((t) => t.id === value)!,
  patchTenantSettings: async (id: string, patch: Record<string, unknown>) => {
    patches.push(patch);
    const t = tenants.find((x) => x.id === id)!;
    t.settings = { ...t.settings, ...patch };
  },
  tenantContext: (t: unknown) => ({ tenant: t }),
  tenantDirectory: async () => tenants,
  invalidateTenantDirectory: () => {},
}));
vi.mock("@/channels/telegram/webhook-setup.server", () => ({
  ensureTelegramWebhook: async () => ({ ok: true, url: "u", pending: 0 }),
  releaseTelegramToV1: async () => {},
}));
vi.mock("@/channels/telegram/vip-webhook-setup.server", () => ({
  ensureVipWebhook: async () => ({ ok: true, url: null, pending: 0 }),
}));
vi.mock("./story-tags-import.server", () => ({
  planLegacyStoryTags: async () => ({ add: 0, dropped: 0, merged: [] }),
  storyTagsNote: () => null,
}));
vi.mock("@/channels/zernio/ice-breakers.server", () => ({
  refreshIceBreakers: async () => ({ ok: true }),
  releaseIceBreakersToV1: async () => {},
}));

const { setServedBy, setServedByBulk, preflightAll } = await import("./client-settings.server");
const { manualServedByRefused } = await import("@/v4/transfer/cutover");

beforeEach(() => {
  patches.length = 0;
  tenants = [
    { id: "v4shop", name: "Б", modules: { shop: true }, settings: { served_by: "v4" } },
    { id: "v1shop", name: "А", modules: { shop: true }, settings: {} },
  ];
});

describe("флаг магазина v4 вручную не меняется (24.4)", () => {
  it("правило: отказ только у магазина на v4", () => {
    expect(manualServedByRefused("v4")).toBe(true);
    expect(manualServedByRefused("v2")).toBe(false);
    expect(manualServedByRefused(undefined)).toBe(false);
  });

  it("одиночный флаг v2 и v1 у магазина v4 — отказ, флаг не записан", async () => {
    await expect(setServedBy("v4shop", "v2", "op")).rejects.toThrow(/пульт/);
    await expect(setServedBy("v4shop", "v1", "op")).rejects.toThrow(/пульт/);
    expect(patches).toEqual([]);
    expect(tenants[0]!.settings.served_by).toBe("v4");
  });

  it("массовый переезд пропускает магазин v4 с ошибкой, остальных переводит", async () => {
    const r = await setServedByBulk(["v4shop", "v1shop"], "op");
    expect(r[0]).toMatchObject({ id: "v4shop", ok: false });
    expect(r[1]).toMatchObject({ id: "v1shop", ok: true });
    expect(tenants[0]!.settings.served_by).toBe("v4");
    expect(tenants[1]!.settings.served_by).toBe("v2");
  });

  it("кандидаты на переезд v1 → v2 — без магазинов v4", async () => {
    const list = await preflightAll();
    expect(list.map((c) => c.id)).toEqual(["v1shop"]);
  });

  it("API оператора проверяет то же правило до записи", () => {
    const src = readFileSync("src/routes/api/operator/bots.ts", "utf8");
    expect(src).toContain("manualServedByRefused(prevServedBy)");
    expect(src.indexOf("manualServedByRefused(prevServedBy)")).toBeLessThan(
      src.indexOf('db.from("bots").update(patch)'),
    );
  });
});
