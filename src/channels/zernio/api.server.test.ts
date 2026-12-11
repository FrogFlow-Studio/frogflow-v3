import { afterEach, describe, expect, it, vi } from "vitest";
import { setEnvForTests } from "@/config/env";
import {
  DM_BUTTON_TITLE_MAX,
  buttonTitle,
  capButtonText,
  IG_BUTTONS_TEXT_MAX,
  downloadAttachment,
  normalizeDmButtons,
  listConversationMessages,
  listProfiles,
  readCapped,
  refreshAttachmentUrl,
  editInboxMessage,
  sendInboxMessage,
  zernioSentMessageId,
} from "./api.server";
import { isAttachmentRejected } from "./errors";

afterEach(() => {
  setEnvForTests(undefined);
  vi.unstubAllGlobals();
});

it("uses the secondary key only for the configured Educational Bot account", async () => {
  setEnvForTests({
    ZERNIO_API_KEY: "primary",
    ZERNIO_EDUCATIONAL_API_KEY: "educational",
    ZERNIO_EDUCATIONAL_ACCOUNT_ID: "education-account",
  });
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}));
  vi.stubGlobal("fetch", fetchMock);
  expect((await sendInboxMessage("c1", "education-account", "hello")).ok).toBe(true);
  expect((await sendInboxMessage("c2", "other-account", "hello")).ok).toBe(true);
  expect(
    fetchMock.mock.calls.map(([, init]) => new Headers(init.headers).get("authorization")),
  ).toEqual(["Bearer educational", "Bearer primary"]);
});

describe("downloadAttachment — чек из вложения Zernio", () => {
  it("медиа WhatsApp: ключ Zernio в заголовке, accountId из ссылки события не дублируется", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "sk_test" });
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const file = await downloadAttachment(
      "https://zernio.com/api/v1/whatsapp/media/media-1?accountId=from-event",
    );
    expect(file?.mime).toBe("image/jpeg");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).searchParams.getAll("accountId")).toEqual(["from-event"]);
    expect(init.headers).toEqual({ Authorization: "Bearer sk_test" });
  });
});

describe("readCapped — вложение не больше лимита", () => {
  const stream = (sizes: number[], pulled: number[]) =>
    new ReadableStream<Uint8Array>({
      pull(c) {
        const n = sizes.shift();
        if (n == null) return c.close();
        pulled.push(n);
        c.enqueue(new Uint8Array(n));
      },
    });

  it("в пределах лимита — всё тело целиком", async () => {
    const bytes = await readCapped(new Response(stream([3, 4], [])), 10);
    expect(bytes?.byteLength).toBe(7);
  });

  it("Content-Length больше лимита — отказ без чтения тела", async () => {
    const pulled: number[] = [];
    const res = new Response(stream([5], pulled), { headers: { "content-length": "999" } });
    expect(await readCapped(res, 10)).toBeNull();
    expect(pulled).toEqual([]);
  });

  it("без Content-Length чтение обрывается, как только тело перевалило за лимит", async () => {
    const pulled: number[] = [];
    const res = new Response(stream([6, 6, 6, 6, 6], pulled));
    expect(await readCapped(res, 10)).toBeNull();
    expect(pulled.length).toBeLessThan(5);
  });

  it("огромный документ из WhatsApp не скачивается", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "sk_test" });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(new Uint8Array(1), {
            headers: { "content-length": String(500 * 1024 * 1024) },
          }),
      ),
    );
    expect(await downloadAttachment("https://zernio.com/api/v1/whatsapp/media/big")).toBeNull();
  });
});

describe("адрес API Zernio (опись v1: tests/zernio-base-url.test.ts)", () => {
  it("calls the JSON API even when Vercel contains only the Zernio host", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "sk_test", ZERNIO_BASE_URL: "https://zernio.com" });
    const fetchMock = vi.fn(async () => Response.json({ profiles: [] }));
    vi.stubGlobal("fetch", fetchMock);
    await listProfiles();
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toBe("https://zernio.com/api/v1/profiles");
  });

  it("reports a useful configuration error for an HTML response", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "sk_test", ZERNIO_BASE_URL: "https://zernio.com/app" });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<!doctype html><html></html>", {
            headers: { "content-type": "text/html" },
          }),
      ),
    );
    await expect(listProfiles()).rejects.toThrow(/Проверьте ZERNIO_BASE_URL/);
  });
});

describe("listConversationMessages — хвост переписки", () => {
  it("просит у Zernio последние сто сообщений (новые первыми) и отдаёт их по времени", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "sk_test" });
    const fetchMock = vi.fn(async () =>
      Response.json({
        messages: [
          { direction: "outgoing", message: "третье", createdAt: "2026-09-01T12:03:00Z" },
          { direction: "incoming", message: "второе", createdAt: "2026-09-01T12:02:00Z" },
          { direction: "incoming", message: "первое", createdAt: "2026-09-01T12:01:00Z" },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const tail = await listConversationMessages("acc-1", "conv/1");
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    const u = new URL(url);
    expect(u.pathname.endsWith("/inbox/conversations/conv%2F1/messages")).toBe(true);
    expect(u.searchParams.get("accountId")).toBe("acc-1");
    expect(u.searchParams.get("limit")).toBe("100");
    // Без sortOrder=desc длинный диалог отдавал первые сто — самые старые, без ответа менеджера.
    expect(u.searchParams.get("sortOrder")).toBe("desc");
    expect(tail.map((m) => m.message)).toEqual(["первое", "второе", "третье"]);
  });
});

describe("отказ из-за вложения — повторяем без него, иной отказ — нет", () => {
  const limitation = '{"error":"Attachments are not supported","code":"PLATFORM_LIMITATION"}';
  it("400 PLATFORM_LIMITATION на отправку с фото — отказ вложения по isAttachmentRejected", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "sk_test" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(limitation, { status: 400 })),
    );
    const r = await sendInboxMessage("conv", "acc", "Пазлы", {
      platform: "instagram",
      attachmentUrl: "https://app.test/api/img/x.jpg",
    });
    expect(r.ok).toBe(false);
    expect(isAttachmentRejected(r.failure)).toBe(true);
  });

  it("500 на отправку с фото — не отказ вложения (платформа могла уже принять)", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "sk_test" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(limitation, { status: 500 })),
    );
    const r = await sendInboxMessage("conv", "acc", "Пазлы", {
      platform: "instagram",
      attachmentUrl: "https://app.test/api/img/x.jpg",
    });
    expect(r.ok).toBe(false);
    expect(isAttachmentRejected(r.failure)).toBe(false);
  });
});

describe("id отправленного сообщения", () => {
  it("берёт data.messageId и не выдумывает id из пустого ответа", () => {
    expect(zernioSentMessageId({ success: true, data: { messageId: " mid-1 " } })).toBe("mid-1");
    expect(zernioSentMessageId({ success: true, data: { message_id: 42 } })).toBe("42");
    expect(zernioSentMessageId({ success: true })).toBeNull();
    expect(zernioSentMessageId({ success: true, data: {} })).toBeNull();
    expect(zernioSentMessageId(null)).toBeNull();
  });

  it("ответ с id возвращает его; ответ без id — успех без номера", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "k" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ success: true, data: { messageId: "mid-9" } })),
    );
    expect(await sendInboxMessage("conv", "acc", "Статус", { platform: "instagram" })).toEqual({
      ok: true,
      messageId: "mid-9",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ success: true, data: {} })),
    );
    expect(await sendInboxMessage("conv", "acc", "Статус", { platform: "whatsapp" })).toEqual({
      ok: true,
    });
  });

  it("правка: 200 тем же id; 400 Instagram — отказ и второго запроса нет", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "k" });
    const ok = vi.fn(async () => Response.json({ success: true, data: { messageId: "mid-1" } }));
    vi.stubGlobal("fetch", ok);
    const edited = await editInboxMessage("conv", "mid-1", "acc", "Оплачено", "instagram");
    expect(edited).toEqual({ ok: true, messageId: "mid-1" });
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/inbox/conversations/conv/messages/mid-1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({ accountId: "acc", text: "Оплачено" });

    const denied = vi.fn(
      async () => new Response('{"error":"not supported","code":"not_supported"}', { status: 400 }),
    );
    vi.stubGlobal("fetch", denied);
    const failed = await editInboxMessage("conv", "mid-1", "acc", "Оплачено", "whatsapp");
    expect(failed.ok).toBe(false);
    expect(failed.failure?.status).toBe(400);
    expect(denied).toHaveBeenCalledTimes(1);
  });
});

describe("кнопки Direct/WhatsApp — заголовок не длиннее 20 символов", () => {
  it("длинная кнопка продавца обрезается с «…», короткая и эмодзи не портятся", () => {
    const [long, short, emoji] = normalizeDmButtons([
      { type: "postback", title: "  Получить бесплатный урок сейчас  ", payload: "LESSON" },
      { type: "url", title: "Каталог", url: "https://example.com" },
      { type: "postback", title: "🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁🎁", payload: "G" },
    ]);
    expect(long!.title).toBe("Получить бесплатный…");
    expect(long!.title.length).toBe(DM_BUTTON_TITLE_MAX);
    expect(long!.payload).toBe("LESSON");
    expect(short!.title).toBe("Каталог");
    // 🎁 — две единицы UTF-16: входит девять и «…».
    expect(emoji!.title).toBe(`${"🎁".repeat(9)}…`);
  });

  it("составные эмодзи не рвутся, итог не длиннее 20 единиц UTF-16", () => {
    const family = "👨‍👩‍👧‍👦"; // 11 единиц
    const flag = "🇰🇿"; // 4
    const thumb = "👍🏽"; // 4
    const graphemes = (s: string) =>
      Array.from(
        new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s),
        (x) => x.segment,
      );
    for (const [input, expected] of [
      [`Семья ${family} ура`, `Семья ${family} у…`],
      [`${flag}${flag}${flag}${flag}${flag}${flag}`, `${flag}${flag}${flag}${flag}…`],
      [`Класс ${thumb}${thumb}${thumb}${thumb}`, `Класс ${thumb}${thumb}${thumb}…`],
    ] as const) {
      const title = buttonTitle(input);
      expect(title).toBe(expected);
      expect(title.length).toBeLessThanOrEqual(DM_BUTTON_TITLE_MAX);
      for (const g of graphemes(title.slice(0, -1))) expect(graphemes(input)).toContain(g);
    }
    expect(buttonTitle(`${family}${family}`)).toBe(`${family}…`);
    expect(buttonTitle(`  ${flag} Казахстан  `)).toBe(`${flag} Казахстан`);
  });
});

describe("refreshAttachmentUrl — свежая ссылка на вложение Instagram", () => {
  it("просит JSON по id сообщения у Meta, месту вложения и аккаунту", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "sk_test" });
    const fetchMock = vi.fn(async () =>
      Response.json({ status: "success", url: "https://cdn.test/fresh.jpg", refreshed: true }),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await refreshAttachmentUrl("conv/1", "mid-1", 2, "acc-1")).toBe(
      "https://cdn.test/fresh.jpg",
    );
    const u = new URL((fetchMock.mock.calls[0] as unknown as [string])[0]);
    expect(u.pathname.endsWith("/inbox/conversations/conv%2F1/messages/mid-1/attachments/2")).toBe(
      true,
    );
    expect(u.searchParams.get("accountId")).toBe("acc-1");
    expect(u.searchParams.get("format")).toBe("json");
  });

  it("404 или ссылка не http(s) — null, без исключения", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "sk_test" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "not found" }, { status: 404 })),
    );
    expect(await refreshAttachmentUrl("c", "m", 0, "a")).toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ url: "javascript:alert(1)" })),
    );
    expect(await refreshAttachmentUrl("c", "m", 0, "a")).toBeNull();
  });
});

describe("Instagram: текст с кнопками не длиннее 640 знаков (Копилка русоведа 09.10)", () => {
  it("длинный текст с кнопками уходит обрезанным, а не отклоняется целиком", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "k" });
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const long = "Палитра средств выразительности. ".repeat(40);
    const r = await sendInboxMessage("conv-1", "acc-1", long, {
      platform: "instagram",
      buttons: [{ type: "postback", title: "В корзину", payload: "BUY:1" }],
    });
    expect(r.ok).toBe(true);
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    );
    expect(body.message.length).toBeLessThanOrEqual(IG_BUTTONS_TEXT_MAX);
    expect(body.message.endsWith("…")).toBe(true);
    expect(body.buttons).toHaveLength(1);
  });

  it("без кнопок и в WhatsApp текст не трогаем; эмодзи на обрезе не рвётся", async () => {
    setEnvForTests({ ZERNIO_API_KEY: "k" });
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const long = "а".repeat(900);
    await sendInboxMessage("conv-1", "acc-1", long, { platform: "instagram" });
    await sendInboxMessage("conv-1", "acc-1", long, {
      platform: "whatsapp",
      buttons: [{ type: "postback", title: "Ок", payload: "OK" }],
    });
    for (const call of fetchMock.mock.calls as unknown as Array<[string, RequestInit]>)
      expect(JSON.parse(String(call[1].body)).message).toBe(long);
    const emoji = `${"а".repeat(IG_BUTTONS_TEXT_MAX - 2)}🎁🎁`;
    expect(capButtonText(emoji)).toBe(`${"а".repeat(IG_BUTTONS_TEXT_MAX - 2)}…`);
  });
});
