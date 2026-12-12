import { afterEach, describe, expect, it, vi } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import { setEnvForTests } from "@/config/env";
import { CONNECT_FAILED } from "@/channels/zernio/errors";
import { postCard } from "./shop-hook";
import {
  keyboardRows,
  postTelegramCard,
  postZernioCard,
  sendTelegramCard,
  soleZernioAccount,
  telegramOutcome,
  v4BuyerSender,
  v4SellerTarget,
  zernioOutcome,
} from "./senders.server";

afterEach(() => {
  setEnvForTests(undefined);
  vi.unstubAllGlobals();
});

/**
 * Настоящие отправители v4: что сказал канал → sent / failed / unknown.
 * «Могло дойти» (обрыв, тайм-аут, 5xx, 500 Zernio) — unknown, без повтора.
 */

function fakeTelegram(answers: Record<string, TgResult>) {
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  const api: TelegramApi = {
    call: async <T>(method: string, payload?: unknown) => {
      const p = payload as Record<string, unknown>;
      calls.push({ method, payload: p });
      return (answers[String(p.chat_id)] ?? { ok: true }) as TgResult<T>;
    },
    fileUrl: (f) => f,
  };
  return { api, calls };
}

const signal = AbortSignal.timeout(1000);

describe("карточка Telegram", () => {
  it("правку отвергли — новое сообщение; обрыв вторым не закрываем", async () => {
    const rejected = fakeTelegram({});
    rejected.api.call = async <T>(method: string) => {
      return (
        method === "editMessageText" ? { ok: false, error_code: 400 } : { ok: true }
      ) as TgResult<T>;
    };
    const calls: string[] = [];
    const orig = rejected.api.call.bind(rejected.api);
    rejected.api.call = async <T>(method: string, payload?: unknown) => {
      calls.push(method);
      return orig<T>(method, payload);
    };
    await sendTelegramCard(rejected.api, {
      chatId: "1",
      text: "Палитра",
      editMessageId: "9",
      buttons: [{ label: "Купить", data: "offer:ABCDEFGH" }],
    });
    expect(calls).toEqual(["editMessageText", "sendMessage"]);

    const lost = fakeTelegram({});
    const lostCalls: string[] = [];
    lost.api.call = async <T>(method: string) => {
      lostCalls.push(method);
      return { ok: false } as TgResult<T>;
    };
    await sendTelegramCard(lost.api, {
      chatId: "1",
      text: "Палитра",
      editMessageId: "9",
      photoUrl: "https://cdn.test/p.jpg",
      buttons: [],
    });
    expect(lostCalls).toEqual(["editMessageCaption"]);
  });

  it("кнопки рядами по две, длинная подпись — своим рядом", async () => {
    const t = fakeTelegram({});
    await sendTelegramCard(t.api, {
      chatId: "1",
      text: "Палитра",
      buttons: [
        { label: "Купить", data: "offer:A" },
        { label: "Назад", data: "back" },
        { label: "Очень длинная подпись кнопки", data: "x" },
        { label: "Ещё", data: "y" },
      ],
    });
    const keys = t.calls[0]!.payload.reply_markup as { inline_keyboard: { text: string }[][] };
    expect(keys.inline_keyboard.map((r) => r.map((b) => b.text))).toEqual([
      ["Купить", "Назад"],
      ["Очень длинная подпись кнопки"],
      ["Ещё"],
    ]);
    expect(keyboardRows([], String)).toEqual([]);
  });

  it("фото точно отвергнуто — та же карточка текстом; обрыв фото не дублируем", async () => {
    const t = fakeTelegram({});
    t.api.call = async <T>(method: string, payload?: unknown) => {
      t.calls.push({ method, payload: payload as Record<string, unknown> });
      return (
        method === "sendPhoto"
          ? { ok: false, error_code: 400, description: "wrong type of the web page content" }
          : { ok: true, result: { message_id: 77 } }
      ) as TgResult<T>;
    };
    const card = {
      chatId: "1",
      text: "Палитра",
      photoUrl: "https://cdn.test/p.jpg",
      buttons: [{ label: "Купить", data: "offer:A" }],
    };
    const r = await postTelegramCard(t.api, card);
    expect(t.calls.map((c) => c.method)).toEqual(["sendPhoto", "sendMessage"]);
    expect(t.calls[1]!.payload.text).toBe("Палитра");
    expect(t.calls[1]!.payload.reply_markup).toEqual(t.calls[0]!.payload.reply_markup);
    expect(r).toEqual({ outcome: "sent", messageId: "77" });

    const lost = fakeTelegram({});
    lost.api.call = async <T>(method: string, payload?: unknown) => {
      lost.calls.push({ method, payload: payload as Record<string, unknown> });
      return { ok: false, error_code: 502 } as TgResult<T>;
    };
    const r2 = await postTelegramCard(lost.api, card);
    expect(lost.calls.map((c) => c.method)).toEqual(["sendPhoto"]);
    expect(r2.outcome).toBe("unknown");
  });
});

describe("карточка Instagram и WhatsApp", () => {
  const to = {
    conversationId: "conv-1",
    accountId: "acc-1",
    channel: "instagram" as const,
  };

  it("id из ответа сохраняется; без id сообщение одно и номера нет", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "k" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ success: true, data: { messageId: "ig-1" } })),
    );
    const withId = await postZernioCard(to, {
      text: "№1\nНе оплачено",
      buttons: [{ label: "Я оплатил", data: "receipt" }],
    });
    expect(withId).toEqual({ outcome: "sent", messageId: "ig-1" });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ success: true })),
    );
    const bare = await postZernioCard(to, { text: "№1", buttons: [] });
    expect(bare).toEqual({ outcome: "sent", messageId: null });
  });

  it("правку отвергли — ровно одно новое сообщение, пачки нет", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "k" });
    const methods: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        methods.push(init?.method ?? "GET");
        if (init?.method === "PATCH")
          return new Response('{"error":"not supported"}', { status: 400 });
        return Response.json({ success: true, data: { messageId: "ig-2" } });
      }),
    );
    const posted = await postCard(
      {
        op: "edit",
        messageId: "ig-1",
        card: {
          screen: "order",
          text: "№1\nОплачено: 10.00 KZT",
          buttons: [{ label: "Назад", data: "back" }],
        },
      },
      "buyer",
      (message) => postZernioCard(to, message),
    );
    expect(methods).toEqual(["PATCH", "POST"]);
    expect(posted).toEqual({ outcome: "sent", messageId: "ig-2" });
  });
});

describe("итог отправки", () => {
  it("Telegram: принял — sent; 4xx — failed; 429, 5xx, обрыв — unknown", () => {
    expect(telegramOutcome({ ok: true })).toBe("sent");
    expect(telegramOutcome({ ok: false, error_code: 403 })).toBe("failed");
    expect(telegramOutcome({ ok: false, error_code: 429 })).toBe("unknown");
    expect(telegramOutcome({ ok: false, error_code: 502 })).toBe("unknown");
    expect(telegramOutcome({ ok: false })).toBe("unknown");
  });

  it("Zernio: 500 и тайм-аут — unknown; 400 и «не соединились» — failed; не подключён — failed", () => {
    expect(zernioOutcome({ ok: true })).toBe("sent");
    expect(zernioOutcome({ ok: false, failure: { status: 500 } })).toBe("unknown");
    expect(zernioOutcome({ ok: false, failure: { status: null } })).toBe("unknown");
    expect(zernioOutcome({ ok: false, failure: { status: 400 } })).toBe("failed");
    expect(zernioOutcome({ ok: false, failure: { status: null, code: CONNECT_FAILED } })).toBe(
      "failed",
    );
    expect(zernioOutcome({ ok: false, error: "нет ключа" })).toBe("failed");
  });
});

describe("отправитель покупателю", () => {
  it("Telegram — в чат покупателя ботом магазина, без превью ссылки", async () => {
    const tg = fakeTelegram({});
    const send = v4BuyerSender({ telegram: tg.api, zernioAccount: {} });
    expect(
      await send(
        "telegram",
        { externalId: "777", conversationId: null, accountId: null },
        "Ваш заказ",
        signal,
      ),
    ).toBe("sent");
    expect(tg.calls).toEqual([
      {
        method: "sendMessage",
        payload: { chat_id: "777", text: "Ваш заказ", link_preview_options: { is_disabled: true } },
      },
    ]);
    // С кнопкой: «Купить» уходит под тем же сообщением.
    await send(
      "telegram",
      { externalId: "777", conversationId: null, accountId: null },
      "Снова в наличии",
      signal,
      [{ label: "Купить", data: "open:p1" }],
    );
    expect(tg.calls[1]!.payload.reply_markup).toEqual({
      inline_keyboard: [[{ text: "Купить", callback_data: "open:p1" }]],
    });
  });

  it("Telegram отказал (бот заблокирован) — failed; бота нет — failed", async () => {
    const tg = fakeTelegram({ "777": { ok: false, error_code: 403 } });
    expect(
      await v4BuyerSender({ telegram: tg.api, zernioAccount: {} })(
        "telegram",
        { externalId: "777", conversationId: null, accountId: null },
        "x",
        signal,
      ),
    ).toBe("failed");
    expect(
      await v4BuyerSender({ telegram: null, zernioAccount: {} })(
        "telegram",
        { externalId: "777", conversationId: null, accountId: null },
        "x",
        signal,
      ),
    ).toBe("failed");
  });

  it("Instagram — в переписку Zernio с аккаунтом магазина; 500 — unknown", async () => {
    const calls: unknown[][] = [];
    let answer: SendResult = { ok: true };
    const send = v4BuyerSender({
      telegram: null,
      zernioAccount: { instagram: "acc-ig", whatsapp: "acc-wa" },
      sendInbox: async (...args) => {
        calls.push(args);
        return answer;
      },
    });
    const to = { externalId: "ig-user", conversationId: "conv-1", accountId: null };
    expect(await send("instagram", to, "Ссылка", signal)).toBe("sent");
    expect(calls).toEqual([
      ["conv-1", "acc-ig", "Ссылка", { platform: "instagram", idempotencyScope: "v4" }],
    ]);
    answer = { ok: false, failure: { status: 500 } };
    expect(await send("whatsapp", to, "Ссылка", signal)).toBe("unknown");
    expect(calls.at(-1)!.slice(0, 2)).toEqual(["conv-1", "acc-wa"]);
  });

  it("нет переписки или аккаунта — failed без вызова Zernio", async () => {
    let called = 0;
    const send = v4BuyerSender({
      telegram: null,
      zernioAccount: { instagram: "acc-ig" },
      sendInbox: async () => {
        called++;
        return { ok: true };
      },
    });
    expect(
      await send(
        "instagram",
        { externalId: "u", conversationId: null, accountId: null },
        "x",
        signal,
      ),
    ).toBe("failed");
    expect(
      await send(
        "whatsapp",
        { externalId: "u", conversationId: "conv", accountId: null },
        "x",
        signal,
      ),
    ).toBe("failed");
    expect(called).toBe(0);
  });
});

describe("аккаунт Zernio", () => {
  it("свой аккаунт покупателя важнее аккаунта магазина", async () => {
    const calls: unknown[][] = [];
    const send = v4BuyerSender({
      telegram: null,
      zernioAccount: { instagram: "acc-shop" },
      sendInbox: async (...args) => {
        calls.push(args);
        return { ok: true };
      },
    });
    await send(
      "instagram",
      { externalId: "u", conversationId: "c", accountId: "acc-2" },
      "x",
      signal,
    );
    expect(calls[0]!.slice(0, 2)).toEqual(["c", "acc-2"]);
  });

  it("единственный действующий аккаунт магазина; несколько, чужой или просроченный — null", () => {
    const z = (accounts: { id: string; platform: string; expired?: boolean }[], ids: string[]) => ({
      account_ids: ids,
      accounts,
    });
    expect(soleZernioAccount(z([{ id: "a", platform: "instagram" }], ["a"]), "instagram")).toBe(
      "a",
    );
    expect(
      soleZernioAccount(z([{ id: "a", platform: "instagram" }], ["a"]), "whatsapp"),
    ).toBeNull();
    expect(
      soleZernioAccount(
        z(
          [
            { id: "a", platform: "instagram" },
            { id: "b", platform: "instagram" },
          ],
          ["a", "b"],
        ),
        "instagram",
      ),
    ).toBeNull();
    expect(soleZernioAccount(z([{ id: "a", platform: "instagram" }], []), "instagram")).toBeNull();
    expect(
      soleZernioAccount(z([{ id: "a", platform: "instagram", expired: true }], ["a"]), "instagram"),
    ).toBeNull();
    expect(soleZernioAccount(undefined, "instagram")).toBeNull();
  });
});

describe("адресат уведомлений продавца", () => {
  it("нет бота или чатов — null (уведомление «некуда отправить»)", () => {
    const tg = fakeTelegram({});
    expect(v4SellerTarget({ telegram: null, chatIds: ["1"], lang: "ru" })).toBeNull();
    expect(v4SellerTarget({ telegram: tg.api, chatIds: ["", ""], lang: "ru" })).toBeNull();
  });

  it("каждому чату по одному сообщению, повторы чатов убраны; дошло хоть одному — sent", async () => {
    const tg = fakeTelegram({ "1": { ok: false, error_code: 403 } });
    const t = v4SellerTarget({ telegram: tg.api, chatIds: ["1", "2", "2"], lang: "kk" })!;
    expect(t.lang).toBe("kk");
    expect(await t.send("Чек", signal)).toBe("sent");
    expect(tg.calls.map((c) => c.payload.chat_id)).toEqual(["1", "2"]);
  });

  it("всем точно отказано — failed; хоть один «неизвестно» — unknown", async () => {
    const no = fakeTelegram({
      "1": { ok: false, error_code: 403 },
      "2": { ok: false, error_code: 400 },
    });
    expect(
      await v4SellerTarget({ telegram: no.api, chatIds: ["1", "2"], lang: "ru" })!.send(
        "x",
        signal,
      ),
    ).toBe("failed");
    const maybe = fakeTelegram({ "1": { ok: false, error_code: 403 }, "2": { ok: false } });
    expect(
      await v4SellerTarget({ telegram: maybe.api, chatIds: ["1", "2"], lang: "ru" })!.send(
        "x",
        signal,
      ),
    ).toBe("unknown");
  });
});

describe("два аккаунта Instagram, у покупателя аккаунт не записан (5.11)", () => {
  const to = { externalId: "u", conversationId: "c", accountId: null };

  it("первый ответил «не та переписка» — пишем через второй и запоминаем его", async () => {
    const calls: string[] = [];
    const remembered: unknown[][] = [];
    const send = v4BuyerSender({
      telegram: null,
      zernioAccount: { instagram: null },
      zernioAccounts: { instagram: ["acc-a", "acc-b"] },
      remember: async (...args) => remembered.push(args),
      sendInbox: async (_c, account) => {
        calls.push(account);
        return account === "acc-a"
          ? { ok: false, error: "not found", failure: { status: 404 } }
          : { ok: true };
      },
    });
    expect(await send("instagram", to, "x", signal)).toBe("sent");
    expect(calls).toEqual(["acc-a", "acc-b"]);
    expect(remembered).toEqual([["instagram", "u", "acc-b"]]);
  });

  it("«могло дойти», лимит или окно 24 часа — второй аккаунт не пробуем", async () => {
    for (const failure of [
      { status: 500 },
      { status: 429 },
      { status: 400, platformCode: 10, platformSubcode: 2018278 },
    ]) {
      const calls: string[] = [];
      const send = v4BuyerSender({
        telegram: null,
        zernioAccount: {},
        zernioAccounts: { instagram: ["acc-a", "acc-b"] },
        sendInbox: async (_c, account) => {
          calls.push(account);
          return { ok: false, error: "x", failure };
        },
      });
      await send("instagram", to, "x", signal);
      expect(calls).toEqual(["acc-a"]);
    }
  });

  it("записанный аккаунт не подменяем: его отказ — failed, без перебора", async () => {
    const calls: string[] = [];
    const send = v4BuyerSender({
      telegram: null,
      zernioAccount: {},
      zernioAccounts: { instagram: ["acc-a", "acc-b"] },
      sendInbox: async (_c, account) => {
        calls.push(account);
        return { ok: false, error: "x", failure: { status: 404 } };
      },
    });
    expect(await send("instagram", { ...to, accountId: "acc-b" }, "x", signal)).toBe("failed");
    expect(calls).toEqual(["acc-b"]);
  });

  it("все аккаунты отказали — failed; аккаунтов нет — без вызова Zernio", async () => {
    let n = 0;
    const send = v4BuyerSender({
      telegram: null,
      zernioAccount: {},
      zernioAccounts: { instagram: ["acc-a", "acc-b"], whatsapp: [] },
      sendInbox: async () => {
        n++;
        return { ok: false, error: "x", failure: { status: 403 } };
      },
    });
    expect(await send("instagram", to, "x", signal)).toBe("failed");
    expect(n).toBe(2);
    expect(await send("whatsapp", to, "x", signal)).toBe("failed");
    expect(n).toBe(2);
  });
});
