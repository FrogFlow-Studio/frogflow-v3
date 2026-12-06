import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Маршрут /api/v4/cron/<job> отбирает только магазины с served_by = "v4".
 * Клиенты v1, v2 и без отметки в крон v4 не попадают: их ведёт v3 или v1.
 */

const tenant = (id: string, served_by?: string) => ({
  id,
  name: id,
  modules: {},
  settings: served_by ? { served_by } : {},
  ownerTelegramId: null,
});
const TENANTS = [
  tenant("bot-v1", "v1"),
  tenant("bot-v2", "v2"),
  tenant("bot-none"),
  tenant("bot-v4", "v4"),
];

let authorized = true;
const runs: Array<{ job: string; botIds: readonly string[] }> = [];

vi.mock("@/config/env", () => ({
  env: () => ({ CRON_SECRET: "s", APP_URL: "https://app.test" }),
}));
vi.mock("@/lib/cron-auth", () => ({ isCronAuthorized: () => authorized }));
vi.mock("@/lib/errors", () => ({ reportError: async () => undefined }));
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => ({}) }));
const recorded: Array<{ job: string; ok: boolean; tenants: number }> = [];
vi.mock("@/app/operator/cron-status.server", () => ({
  recordCronRun: async (job: string, run: { ok: boolean; tenants: number }) => {
    recorded.push({ job, ok: run.ok, tenants: run.tenants });
  },
  summarizeResults: (r: Record<string, unknown>) => JSON.stringify(r),
}));
vi.mock("@/core/tenant/resolve.server", () => ({
  tenantDirectory: async () => TENANTS,
  tenantContext: (t: unknown) => ({ tenant: t }),
}));
vi.mock("@/v4/jobs/cron.server", async (orig) => ({
  ...(await orig<typeof import("@/v4/jobs/cron.server")>()),
  runV4Cron: async (job: string, deps: { botIds: readonly string[] }) => {
    runs.push({ job, botIds: deps.botIds });
    return { shops: deps.botIds.length };
  },
}));

const { Route } = await import("@/routes/api/v4.cron.$job");
type Get = (a: { request: Request; params: { job: string } }) => Promise<Response>;
const GET = (Route.options as unknown as { server: { handlers: { GET: Get } } }).server.handlers
  .GET;
const call = (job: string) =>
  GET({ request: new Request(`http://x/api/v4/cron/${job}`), params: { job } });

beforeEach(() => {
  authorized = true;
  runs.length = 0;
  recorded.length = 0;
});

describe("крон v4", () => {
  for (const job of ["tick", "jobs", "notify-now", "notify-digest", "morning"])
    it(`${job}: только магазин v4, клиенты v1, v2 и без отметки — нет`, async () => {
      const res = await call(job);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(runs).toEqual([{ job, botIds: ["bot-v4"] }]);
      expect(await res.json()).toEqual({ job: `v4:${job}`, results: { shops: 1 } });
    });

  it("без секрета крона — 401, ничего не запускается", async () => {
    authorized = false;
    expect((await call("jobs")).status).toBe(401);
    expect(runs).toEqual([]);
  });

  it("неизвестная задача — 404", async () => {
    expect((await call("vip")).status).toBe(404);
    expect(runs).toEqual([]);
  });

  it("запуск с магазинами v4 пишется в журнал кронов как v4-<задание>", async () => {
    await call("tick");
    expect(recorded).toEqual([{ job: "v4-tick", ok: true, tenants: 1 }]);
  });
});

describe("магазины прохода крона v4", () => {
  it("сбой настроек одного магазина не валит остальных", async () => {
    const { shopsOf } = await import("@/app/v4/cron.server");
    const t = (id: string) => tenant(id, "v4") as never;
    const shops = await shopsOf([t("a"), t("b"), t("c")], async (x: { id: string }) => {
      if (x.id === "b") throw new Error("settings down");
      return { botId: x.id } as never;
    });
    expect(shops.map((s: { botId: string }) => s.botId)).toEqual(["a", "c"]);
  });
});
