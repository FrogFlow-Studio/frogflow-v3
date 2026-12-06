import { describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({ value: {} as Record<string, string | null>, fail: false }));
vi.mock("@/core/settings/settings", () => ({
  getSettings: async () => {
    if (settings.fail) throw new Error("db down");
    return settings.value;
  },
}));

import type { TenantContext } from "@/core/tenant/resolve.server";
import { legalLinks } from "./shop-config.server";

const ctx = (modules: Record<string, boolean>, slug: string | null = "demo") =>
  ({
    tenant: { id: "b1", modules, settings: { slug }, custom_domain: null },
    appUrl: "https://app.example",
  }) as unknown as TenantContext;

describe("legalLinks: юр. документы для шага оплаты v4", () => {
  it("модуль включён, оферта и политика написаны — две ссылки витрины", async () => {
    settings.value = { legal_offer: "Текст оферты", legal_privacy: "Текст политики" };
    settings.fail = false;
    const links = await legalLinks(ctx({ legal_docs: true }));
    expect(links?.offer).toMatch(/\/legal\/offer$/);
    expect(links?.privacy).toMatch(/\/legal\/privacy$/);
  });

  it("пустая политика — только оферта", async () => {
    settings.value = { legal_offer: "Текст", legal_privacy: "  " };
    const links = await legalLinks(ctx({ legal_docs: true }));
    expect(links?.offer).toMatch(/\/legal\/offer$/);
    expect(links?.privacy).toBeNull();
  });

  it("модуль выключен или нет витрины — ссылок нет; сбой чтения — согласие спрашиваем", async () => {
    settings.value = { legal_offer: "Текст", legal_privacy: "Текст" };
    expect(await legalLinks(ctx({ legal_docs: false }))).toBeUndefined();
    expect(await legalLinks(ctx({ legal_docs: true }, null))).toBeUndefined();
    settings.fail = true;
    const onFailure = await legalLinks(ctx({ legal_docs: true }));
    expect(onFailure?.offer).toMatch(/\/legal\/offer$/);
    expect(onFailure?.privacy).toMatch(/\/legal\/privacy$/);
    settings.fail = false;
  });
});
