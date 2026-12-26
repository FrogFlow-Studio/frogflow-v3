import { describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";

vi.mock("@/config/env", () => ({
  env: () => ({ SESSION_SECRET: "test-secret-test-secret-test-secret-42" }),
}));
const { orderPageLanguageAsker } = await import("./language-pick");

/** Язык файлов вне Telegram: одно сообщение со ссылкой на страницу заказа, не все языки сразу. */
const BOT = "00000000-0000-0000-0000-0000000000aa";
const ctxOf = (settings: Record<string, unknown>) =>
  ({
    tenant: { id: BOT, archived: false, modules: { shop: true }, settings },
    appUrl: "https://app.test",
  }) as unknown as TenantContext;
const item = {} as never;

describe("orderPageLanguageAsker", () => {
  it("одно сообщение на заказ со ссылкой на страницу, сколько бы позиций ни ждало", async () => {
    const notify = vi.fn(async () => true);
    const ask = orderPageLanguageAsker(ctxOf({ served_by: "v2", slug: "bovi" }), 7, "kk", notify);
    expect(await ask(item, ["ru", "kk"])).toBe(true);
    expect(await ask(item, ["ru", "kk"])).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
    const text = (notify.mock.calls[0] as unknown as [string])[0];
    expect(text).toMatch(/тапсырыс бетінде/);
    expect(text).toMatch(/https:\/\/app\.test\/s\/bovi\/order\/7\?t=/);
  });

  it("заказ с сайта: сообщения нет, выбор — на самой странице", async () => {
    const ask = orderPageLanguageAsker(ctxOf({ served_by: "v2", slug: "bovi" }), 7, "ru");
    expect(await ask(item, ["ru", "kk"])).toBe(true);
  });

  it("страницы заказа нет — спросить негде: позиция не выдана (сбой у продавца)", async () => {
    const notify = vi.fn(async () => true);
    const ask = orderPageLanguageAsker(ctxOf({ served_by: "v2" }), 7, "ru", notify);
    expect(await ask(item, ["ru", "kk"])).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });
});
