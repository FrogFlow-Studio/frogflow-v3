import { beforeEach, describe, expect, it, vi } from "vitest";
import { tenantFromRow, type TenantRow } from "@/core/tenant/directory";
import type { Tenant } from "@/core/tenant/types";
import { issueSession } from "./session-id";

/**
 * Магазин на v4 (served_by = "v4"): продавец входит в админку, но сервер
 * пускает его только в функции, открытые для v4 (`{ v4: true }`). Страницы v3
 * читают и пишут данные v3, у перенесённого магазина они уже не живые.
 */
const session = { data: {} as Record<string, unknown> };
const requireTenant = vi.fn<() => Promise<Tenant>>();

vi.mock("./session.server", async (orig) => ({
  ...(await orig<typeof import("./session.server")>()),
  appSession: async () => session,
}));
vi.mock("./revocation.server", () => ({ isSessionRevoked: async () => false }));
vi.mock("@/core/tenant/resolve.server", () => ({
  requireTenant: (...a: unknown[]) => requireTenant(...(a as [])),
  tenantContext: (tenant: Tenant) => ({ tenant }),
}));

const guards = await import("./guards.server");
const { adminStamp, Unauthorized } = guards;

const BOT = "0bac1f86-5231-4e57-838d-2faa44d42704";
const shop = (served: string, role = "owner") =>
  tenantFromRow({
    id: BOT,
    bot_name: "Демо",
    status: "active",
    vertical: "digital",
    modules: { shop: true, coupons: true, admin_roles: true },
    settings: {
      served_by: served,
      admin:
        role === "owner"
          ? { username: "anna", password_hash: "scrypt$h" }
          : {
              username: "boss",
              password_hash: "scrypt$o",
              users: [{ username: "anna", password_hash: "scrypt$h", role }],
            },
    },
    paused_message: null,
    owner_telegram_id: 1,
    app_url: null,
    archived_at: null,
    bot_token: null,
  } as unknown as TenantRow);

function signIn() {
  session.data = {
    admin: {
      botId: BOT,
      username: "anna",
      stamp: adminStamp(BOT, "anna", "scrypt$h"),
      ...issueSession(),
    },
  };
}

beforeEach(() => {
  session.data = {};
  requireTenant.mockReset();
  signIn();
});

describe("админка магазина на v4", () => {
  it("функции v4 пускают, функции v3 отказывают понятной ошибкой, сессия не сбрасывается", async () => {
    requireTenant.mockResolvedValue(shop("v4"));
    await expect(guards.requireAdmin({ v4: true })).resolves.toMatchObject({ tenant: { id: BOT } });
    await expect(guards.requireAdminRole("manager", { v4: true })).resolves.toBeTruthy();
    await expect(
      guards.requireAdminModule("coupons", undefined, { v4: true }),
    ).resolves.toBeTruthy();
    await expect(guards.adminActor({ v4: true })).resolves.toBe("admin:anna");
    await expect(guards.requireAdminFinance({ v4: true })).resolves.toMatchObject({
      accountant: false,
    });

    for (const call of [
      () => guards.requireAdmin(),
      () => guards.requireAdminRole("manager"),
      () => guards.requireAdminModule("coupons"),
      () => guards.adminRole(),
      () => guards.requireAdminFinance(),
    ])
      await expect(call()).rejects.toMatchObject({ key: "err.auth.v4Closed" });
    expect(session.data.admin).toBeTruthy();
    // Журнал действий и переключатель магазинов видят продавца и на v4.
    await expect(guards.adminIdentity()).resolves.toEqual({ botId: BOT, username: "anna" });
  });

  it("магазин на v2 работает как раньше, клиент v1 не входит никуда", async () => {
    requireTenant.mockResolvedValue(shop("v2"));
    await expect(guards.requireAdmin()).resolves.toBeTruthy();
    await expect(guards.requireAdmin({ v4: true })).resolves.toBeTruthy();
    requireTenant.mockResolvedValue(shop("v1"));
    await expect(guards.requireAdmin()).rejects.toBeInstanceOf(Unauthorized);
    await expect(guards.requireAdmin({ v4: true })).rejects.toBeInstanceOf(Unauthorized);
  });

  it("роль на v4 проверяется как обычно", async () => {
    requireTenant.mockResolvedValue(shop("v4", "viewer"));
    await expect(guards.requireAdmin({ v4: true })).resolves.toBeTruthy();
    await expect(guards.requireAdminRole("manager", { v4: true })).rejects.toMatchObject({
      key: "err.auth.viewOnly",
    });
  });
});
