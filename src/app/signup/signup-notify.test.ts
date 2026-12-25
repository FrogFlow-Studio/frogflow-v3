import { beforeEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";

/** Оператор узнаёт о новом магазине сразу (24.12.2026: PULSE заметили через 12 часов). */
const sent: string[] = [];
let send: (html: string) => Promise<unknown>;
vi.mock("@/app/operator/health-alerts.server", () => ({
  sendOperatorAlert: (html: string) => send(html),
}));
setEnvForTests({ APP_URL: "https://v3.test/" });
const { notifySignup } = await import("./signup-notify.server");

const shop = {
  botId: "b1",
  name: "Pulse <b>",
  vertical: "digital" as const,
  contact: "+7 700 000 00 00",
  origin: { source: "site:google/ads" },
  trial: true,
};

beforeEach(() => {
  sent.length = 0;
  send = async (html) => (sent.push(html), { ok: true });
});

describe("оператору о новой регистрации", () => {
  it("название, ниша, контакт, источник и ссылка на карточку; разметка в названии обезврежена", async () => {
    await notifySignup(shop);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("«Pulse &lt;b&gt;»");
    expect(sent[0]).toContain("Цифровые материалы");
    expect(sent[0]).toContain("+7 700 000 00 00");
    expect(sent[0]).toContain("Google Реклама");
    expect(sent[0]).toContain("https://v3.test/operator/clients/b1");
    expect(sent[0]).not.toContain("Пробный период не включился");
  });

  it("без контакта и источника так и сказано; сорванный пробный период виден", async () => {
    await notifySignup({ ...shop, contact: "  ", origin: null, trial: false });
    expect(sent[0]).toContain("Контакт: не указан");
    expect(sent[0]).toContain("Откуда: неизвестно");
    expect(sent[0]).toContain("Пробный период не включился");
  });

  it("товар не из списка: просьба помочь с настройкой и что продаёт", async () => {
    await notifySignup({
      ...shop,
      origin: { source: "site:google/ads", goods: "other", goodsNote: "ремонт телефонов" },
    });
    expect(sent[0]).toContain("Откуда: Google Реклама\n");
    expect(sent[0]).toContain("Товар не из списка ниш (другое — «ремонт телефонов»)");
  });

  it("сбой отправки регистрацию не роняет, повтора нет", async () => {
    let calls = 0;
    send = async () => {
      calls++;
      throw new Error("база недоступна");
    };
    await expect(notifySignup(shop)).resolves.toBeUndefined();
    send = async () => (calls++, { ok: false, reason: "failed", error: "timeout" });
    await expect(notifySignup(shop)).resolves.toBeUndefined();
    expect(calls).toBe(2);
  });

  it("Telegram завис: продавец ждёт не дольше предела", async () => {
    send = () => new Promise(() => {});
    const t0 = Date.now();
    await notifySignup(shop, 30);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});
