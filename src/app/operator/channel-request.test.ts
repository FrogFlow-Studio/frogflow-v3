import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import { tenantFromRow, type TenantRow } from "@/core/tenant/directory";

/** Заявка продавца на канал в Pro: от очереди оператора до включённых модулей и счёта. */
const db = fakeDb();
type Row = Omit<TenantRow, "settings"> & { settings: { billing: object } };
const row = () => db.tables.bots![0] as unknown as Row;
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => db }));
vi.mock("@/core/tenant/resolve.server", () => ({
  tenantDirectory: async () => [tenantFromRow(row() as unknown as TenantRow)],
  invalidateTenantDirectory: () => {},
  patchTenantSettings: async (_id: string, p: { billing: object }) => {
    const r = row();
    r.settings = { ...r.settings, billing: { ...r.settings.billing, ...p.billing } };
  },
}));
vi.mock("./client-log.server", () => ({ logEvent: async () => {} }));
vi.mock("./operator.server", () => ({ logEvent: async () => {} }));
vi.mock("./owner-messages.server", () => ({ notifyOwner: async () => ({ delivered: ["1"] }) }));

const { listModuleRequests, resolveModuleRequest } = await import("./module-requests.server");
const { planInvoicePreview } = await import("./plans.server");

function setup(plan: string, key: string, billing: object = {}) {
  db.tables.bots = [
    {
      id: "b",
      bot_name: "Магазин",
      status: "active",
      vertical: "digital",
      modules: { shop: true },
      settings: {
        served_by: "v2",
        billing: { plan, connection_paid_at: "2026-10-01", ...billing },
      },
    },
  ];
  db.tables.module_requests = [
    { id: "r", bot_id: "b", module_key: key, status: "pending", requested_at: "2026-12-23" },
  ];
}
const state = () => {
  const t = tenantFromRow(row() as unknown as TenantRow);
  return {
    plan: t.plan,
    instagram: t.modules.instagram,
    whatsapp: t.modules.whatsapp,
    amount: planInvoicePreview(t, {}).amount,
  };
};

describe("заявка на канал в Pro", () => {
  beforeEach(() => (db.tables = {}));

  it("с Basic на Pro с WhatsApp: канал включён, цена Pro без доплаты", async () => {
    setup("digital.basic", "plan:pro:whatsapp");
    expect((await listModuleRequests())[0]).toMatchObject({
      moduleTitle: "Переход на план Pro с WhatsApp вместо Instagram",
      alreadyOn: false,
    });
    await resolveModuleRequest("r", "enable");
    expect(state()).toEqual({
      plan: "digital.pro",
      instagram: false,
      whatsapp: true,
      amount: 19_900,
    });
    expect(db.tables.module_requests![0]!.status).toBe("resolved");
  });

  it("смена канала на Pro и обратно; прежний отключается", async () => {
    setup("digital.pro", "channel:whatsapp");
    await resolveModuleRequest("r", "enable");
    expect(state()).toMatchObject({ instagram: false, whatsapp: true, amount: 19_900 });
    Object.assign(db.tables.module_requests![0]!, {
      module_key: "channel:instagram",
      status: "pending",
    });
    expect((await listModuleRequests())[0]!.alreadyOn).toBe(false);
    await resolveModuleRequest("r", "enable");
    expect(state()).toMatchObject({ instagram: true, whatsapp: false, amount: 19_900 });
  });

  it("пока заявка ждала, план стал Business: оператор видит отказ, план не понижается", async () => {
    setup("digital.business", "channel:whatsapp");
    await expect(resolveModuleRequest("r", "enable")).rejects.toThrow(/только в плане Pro/);
    expect(state().plan).toBe("digital.business");
    expect(db.tables.module_requests![0]!.status).toBe("pending");
  });

  it("второй канал сверх плана: работают оба, доплата одна", async () => {
    setup("digital.pro", "addon:instagram", { pro_channel: "whatsapp" });
    await resolveModuleRequest("r", "enable");
    expect(state()).toMatchObject({ instagram: true, whatsapp: true, amount: 24_900 });
  });
});
