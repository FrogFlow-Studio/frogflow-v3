import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setContactLink } from "../core/contact-link";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";
import { WORD_TEXTS } from "./buyer-texts";
import { HUMAN_REPLY } from "./words";

/**
 * «Позвать человека» без модуля «Поддержка» (167), как v3 кнопка «Связаться»:
 * покупатель слышит, что продавца позвали, и видит ссылку продавца, если она задана.
 */
const A = "e0e0e0e0-0000-4000-8000-00000000e167";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: [],
  minDate: "2026-12-10",
  modules: { helpdesk: false },
};
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

function chat(chatId: string) {
  const calls: { text: string }[] = [];
  const send = async (m: { text: string; buttons: { label: string; data: string }[] }) => {
    calls.push({ text: m.text });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  let n = 0;
  const go = (tap: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
    runShopHook(db(), {
      botId: A,
      shop,
      send,
      event: { eventId: `${chatId}-${++n}`, channel: "telegram", chatId, windowOpen: true, tap },
    });
  return {
    tap: (data: string) => go({ kind: "button", data }),
    say: (text: string) => go({ kind: "text", text }),
    last: () => calls.at(-1)!,
  };
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

const line = (link: string) => WORD_TEXTS.CONTACT_LINE.ru.replace("{link}", link);

describe("«Позвать человека» без модуля «Поддержка»", () => {
  it("без ссылки: кнопка отвечает, что продавца позвали; номера обращения нет", async () => {
    const c = chat("c-1");
    await c.tap("human");
    expect(c.last().text).toContain(HUMAN_REPLY.ru);
    expect(c.last().text).not.toContain("№");
    expect(c.last().text).not.toContain(line("").trim());
  });

  it("со ссылкой: кнопка и слово показывают ссылку продавца, фраза не повторяется", async () => {
    expect(await setContactLink(db(), { botId: A, link: "@frog_help" })).toBe(true);
    const c = chat("c-2");
    await c.tap("human");
    expect(c.last().text).toContain(HUMAN_REPLY.ru);
    expect(c.last().text).toContain(line("@frog_help"));

    await c.say("позовите продавца");
    const t = c.last().text;
    expect(t).toContain(line("@frog_help"));
    expect(t.split(HUMAN_REPLY.ru).length - 1).toBe(1);
  });
});
