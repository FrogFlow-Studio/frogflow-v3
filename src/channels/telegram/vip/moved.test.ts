import { describe, expect, it } from "vitest";
import type { TelegramApi } from "../api";
import { answerVipMoved, vipMovedText } from "./moved";

function fakeApi() {
  const sent: { method: string; payload: { chat_id: number; text: string } }[] = [];
  const api = {
    call: async (method: string, payload: unknown) => {
      sent.push({ method, payload: payload as { chat_id: number; text: string } });
      return { ok: true };
    },
    fileUrl: () => "",
  } as unknown as TelegramApi;
  return { api, sent };
}

describe("VIP-бот магазина v4 отправляет в основной бот", () => {
  it("личное сообщение — одна ссылка на основной бот, на языке покупателя", async () => {
    const { api, sent } = fakeApi();
    const ok = await answerVipMoved(
      api,
      { message: { chat: { id: 42, type: "private" }, from: { language_code: "kk" } } },
      "shop_main_bot",
    );
    expect(ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.payload.chat_id).toBe(42);
    expect(sent[0]!.payload.text).toContain("https://t.me/shop_main_bot?start=src_vip");
    expect(sent[0]!.payload.text).toBe(vipMovedText("kk", "shop_main_bot"));
  });

  it("группа, бот, нет основного бота — молчит", async () => {
    const { api, sent } = fakeApi();
    await answerVipMoved(
      api,
      { message: { chat: { id: -100, type: "supergroup" } } },
      "shop_main_bot",
    );
    await answerVipMoved(
      api,
      { message: { chat: { id: 1, type: "private" }, from: { is_bot: true } } },
      "shop_main_bot",
    );
    await answerVipMoved(api, { message: { chat: { id: 1, type: "private" } } }, undefined);
    await answerVipMoved(api, { chat_member: {} }, "shop_main_bot");
    expect(sent).toHaveLength(0);
  });

  it("4 языка; незнакомый — русский", () => {
    const texts = ["ru", "kk", "en", "uz"].map((l) => vipMovedText(l, "b_bot1"));
    expect(new Set(texts).size).toBe(4);
    expect(vipMovedText("de", "b_bot1")).toBe(vipMovedText("ru", "b_bot1"));
  });
});
