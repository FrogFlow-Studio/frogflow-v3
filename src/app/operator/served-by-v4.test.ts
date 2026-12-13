import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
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

  it("массовый адрес флаг не пишет ни у v4, ни у v1", async () => {
    const r = await setServedByBulk(["v4shop", "v1shop"], "op");
    expect(r[0]).toMatchObject({ id: "v4shop", ok: false });
    expect(r[1]).toMatchObject({ id: "v1shop", ok: false });
    expect(patches).toEqual([]);
    expect(tenants[0]!.settings.served_by).toBe("v4");
    expect(tenants[1]!.settings.served_by).not.toBe("v2");
  });

  it("кандидаты на переезд v1 → v2 — без магазинов v4", async () => {
    const list = await preflightAll();
    expect(list.map((c) => c.id)).toEqual(["v1shop"]);
  });

  it("API оператора проверяет то же правило до записи", () => {
    const src = readFileSync("src/routes/api/operator/bots.ts", "utf8");
    expect(src).toContain("manualServedByRefused(prevServedBy)");
    expect(src).toContain("force флаг не пишет");
    expect(src.indexOf("input.force")).toBeLessThan(src.indexOf('db.from("bots").update(patch)'));
    expect(src.indexOf("manualServedByRefused(prevServedBy)")).toBeLessThan(
      src.indexOf('db.from("bots").update(patch)'),
    );
  });

  it("флаг v4 ставит только переключение пульта переезда, а ручные входы его не принимают (1.2)", async () => {
    // Ручной вход: функция оператора и API принимают только v1 и v2.
    await expect(setServedBy("v1shop", "v4" as never, "op")).rejects.toThrow(/пульт/);
    expect(tenants[1]!.settings.served_by).not.toBe("v4");
    const api = readFileSync("src/routes/api/operator/bots.ts", "utf8");
    expect(api).toContain('served_by: z.enum(["v1", "v2"])');
    // Во всём src запись served_by «v4» — только в move.server (подготовка и предполёт).
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)) files.push(p);
      }
    };
    walk("src");
    const writers = files.filter((f) =>
      /served_by:\s*(?:"v4"|to as "v4"|\(?["']v4["'])/.test(readFileSync(f, "utf8")),
    );
    expect(writers).toEqual(["src/v4/transfer/move.server.ts"]);
  });
});
