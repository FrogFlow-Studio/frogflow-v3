import { afterEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";

vi.mock("@/core/tenant/resolve.server", () => ({
  tenantDirectory: async () => [
    { id: "a", settings: { served_by: "v2" } },
    { id: "b", settings: {} },
  ],
}));
vi.mock("@/app/auth/guards.server", () => ({
  requireOperator: async () => {
    throw new Error("Unauthorized");
  },
}));

const { Route } = await import("@/routes/api/health");
type Handler = (a: { request: Request }) => Promise<Response>;
const GET = (Route.options as unknown as { server: { handlers: { GET: Handler } } }).server.handlers
  .GET;

const req = (token?: string) =>
  new Request("https://app.test/api/health", {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

afterEach(() => setEnvForTests(undefined));

describe("/api/health", () => {
  it("без авторизации отдаёт только { ok } и не светит коммит, окружение и число клиентов", async () => {
    setEnvForTests({
      CRON_SECRET: "cron-secret-1234",
      VERCEL_GIT_COMMIT_SHA: "9b4045f0123",
      VERCEL_GIT_COMMIT_REF: "master",
      VERCEL_ENV: "production",
    });
    const body = (await (await GET({ request: req() })).json()) as Record<string, unknown>;
    expect(body).toEqual({ ok: true });
  });

  it("с ключом крона говорит, какая сборка сейчас живая: коммит и ветка", async () => {
    setEnvForTests({
      CRON_SECRET: "cron-secret-1234",
      VERCEL_GIT_COMMIT_SHA: "9b4045f0123",
      VERCEL_GIT_COMMIT_REF: "master",
      VERCEL_ENV: "production",
    });
    const body = (await (await GET({ request: req("cron-secret-1234") })).json()) as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({
      ok: true,
      commit: "9b4045f0123",
      branch: "master",
      env: "production",
      tenantsOnV2: 1,
    });
  });

  it("без переменных сборки коммит и ветка — null, а не ошибка", async () => {
    setEnvForTests({ CRON_SECRET: "cron-secret-1234" });
    const body = (await (await GET({ request: req("cron-secret-1234") })).json()) as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({ ok: true, commit: null, branch: null });
  });

  it("version: 3 и отчёт об окружении: только имена, без значений", async () => {
    setEnvForTests({ CRON_SECRET: "cron-secret-1234", ZERNIO_API_KEY: "zk-very-secret" });
    const text = await (await GET({ request: req("cron-secret-1234") })).text();
    expect(text).not.toContain("zk-very-secret");
    const body = JSON.parse(text) as {
      version: number;
      ok: boolean;
      envReport: { ok: boolean; vars: { name: string; kind: string; set: boolean }[] };
    };
    expect(body.version).toBe(3);
    expect(body.envReport.ok).toBe(true);
    expect(body.envReport.vars.find((v) => v.name === "ZERNIO_API_KEY")).toMatchObject({
      kind: "feature",
      set: true,
    });
    expect(body.envReport.vars.find((v) => v.name === "SMTP_HOST")).toMatchObject({
      kind: "feature",
      set: false,
    });
  });

  it("нет обязательной переменной: ok: false без утечки деталей публично", async () => {
    setEnvForTests(undefined);
    vi.stubEnv("APP_URL", "");
    const body = (await (await GET({ request: req() })).json()) as Record<string, unknown>;
    vi.unstubAllEnvs();
    expect(body).toEqual({ ok: false });
  });
});
