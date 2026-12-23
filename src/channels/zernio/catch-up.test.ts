import { describe, expect, it } from "vitest";
import { mergeMissed, missedTurns } from "./catch-up";
import { customerImageUrls } from "./handle-message";

const NOW = Date.parse("2026-12-20T10:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const msg = (direction: string, message: string, min: number, extra = {}) => ({
  direction,
  message,
  createdAt: ago(min),
  ...extra,
});

describe("что было в диалоге, пока консультант молчал", () => {
  it("адрес покупателя и ответ менеджера попадают в историю по порядку", () => {
    // BOVI 20.12: адрес написан во время паузы, после неё бот спросил его снова.
    const turns = missedTurns(
      [
        msg("incoming", "Беру халат", 610),
        msg("outgoing", "Передаю менеджеру", 609),
        msg("incoming", "Москва, Тверская 1", 600),
        msg("outgoing", "Записала, спасибо", 590, { sentVia: null }),
        msg("incoming", "А когда отправите?", 0),
      ],
      { since: Date.parse(ago(609.5)), ourReplies: ["Передаю менеджеру"], now: NOW },
    );
    expect(turns).toEqual([
      { role: "customer", text: "Москва, Тверская 1" },
      { role: "assistant", text: "Записала, спасибо" },
    ]);
  });

  it("свежие сообщения (их разберёт этот ход), сценарии Zernio и старое — не берём", () => {
    const turns = missedTurns(
      [
        msg("incoming", "старое", 60 * 24 * 9),
        msg("outgoing", "Рассылка", 300, { sentVia: null, broadcastId: "b1" }),
        msg("outgoing", "Правило комментария", 200, { sentVia: null }),
        msg("incoming", "сейчас", 1),
      ],
      { since: null, ourReplies: ["Правило комментария"], now: NOW },
    );
    expect(turns).toEqual([]);
  });

  it("опрос отвечает на сообщение пятиминутной давности — само оно не «пропущенное»", () => {
    const tail = [msg("incoming", "Есть халаты?", 5)];
    const o = { since: null, ourReplies: [], now: NOW };
    expect(missedTurns(tail, { ...o, sentAt: ago(5) })).toEqual([]);
    expect(missedTurns(tail, { ...o, sentAt: ago(0) })).toHaveLength(1);
  });

  it("два вебхука подряд не записывают пропущенное дважды", () => {
    const missed = [{ role: "customer" as const, text: "Москва, Тверская 1" }];
    const once = mergeMissed([{ role: "assistant", text: "Передаю менеджеру" }], missed, 16);
    expect(mergeMissed(once, missed, 16)).toEqual(once);
    expect(once).toHaveLength(2);
  });
});

describe("пересланный пост — картинка для консультанта", () => {
  const m = (a: object, storyMediaUrl: string | null = null) =>
    ({ attachments: [{ index: 0, ...a }], storyMediaUrl }) as never;
  const cdn = "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1";
  it("share со ссылкой на CDN Meta модель видит", () => {
    // BOVI 22.12: восемь пересланных постов подряд получили «фото не дошло».
    expect(customerImageUrls(m({ type: "share", url: cdn }))).toEqual([cdn]);
  });
  it("share-ссылка на саму публикацию или уже привязанная публикация — не фото", () => {
    expect(
      customerImageUrls(m({ type: "share", url: "https://www.instagram.com/p/abc/" })),
    ).toEqual([]);
    expect(customerImageUrls(m({ type: "share", url: cdn }, cdn))).toEqual([]);
  });
});
