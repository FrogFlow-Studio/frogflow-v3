import { describe, expect, it } from "vitest";
import type { Tenant } from "@/core/tenant/types";
import { shopLinks } from "./share-links";

const tenant = (o: {
  telegramTokenEnc?: string | null;
  modules?: Record<string, boolean>;
  settings?: Record<string, unknown>;
}): Tenant =>
  ({
    id: "b",
    archived: false,
    telegramTokenEnc: null,
    modules: {},
    ...o,
    settings: { served_by: "v2", ...(o.settings ?? {}) },
  }) as unknown as Tenant;

describe("ссылки магазина: бот и витрина", () => {
  it("бот подключён и каталог на витрине открыт — обе ссылки, имя без @", () => {
    const t = tenant({
      telegramTokenEnc: "enc",
      modules: { shop: true, web_storefront: true },
      settings: { slug: "kopilka", telegram: { username: "@kopilka_bot" } },
    });
    expect(shopLinks(t, "https://app.test")).toEqual({
      bot: "kopilka_bot",
      store: "https://app.test/s/kopilka",
    });
  });

  it("без токена бота и без витрины — ссылок нет", () => {
    const t = tenant({
      settings: { slug: "kopilka", telegram: { username: "kopilka_bot" } },
      modules: { shop: true },
    });
    expect(shopLinks(t, "https://app.test")).toEqual({ bot: null, store: null });
  });
});
