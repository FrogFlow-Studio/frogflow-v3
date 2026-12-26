import { describe, expect, it } from "vitest";
import type { TelegramApi } from "../api";
import { builderOutbox } from "./outbox";

type Call = { method: string; payload: unknown };

function fakeApi(withUpload = true) {
  const calls: Call[] = [];
  const uploads: Array<{
    method: string;
    fields: Record<string, unknown>;
    type: string;
    size: number;
    once?: boolean;
  }> = [];
  const api: TelegramApi = {
    call: async (method, payload) => {
      calls.push({ method, payload });
      return { ok: true, result: {} as never };
    },
    fileUrl: (p) => p,
    ...(withUpload
      ? {
          upload: async (method, fields, file, opts) => {
            uploads.push({
              method,
              fields,
              type: file.data.type,
              size: file.data.size,
              ...(opts?.once ? { once: true } : {}),
            });
            return { ok: true, result: {} };
          },
        }
      : {}),
  };
  return { api, calls, uploads };
}

describe("отправка своего бота: QR билета", () => {
  it("QR уходит картинкой PNG одной попыткой, с подписью, без ссылки на код", async () => {
    const { api, calls, uploads } = fakeApi();
    const outbox = builderOutbox({
      api,
      notify: async () => {},
      replyHint: "",
      forward: async () => {},
    });
    await outbox.send({
      chatId: "42",
      text: "Ваш билет A-0001",
      media: { kind: "photo", url: "qr:FFT1-ABCDEFGHJKLMNPQRSTUV" },
    });
    expect(calls).toEqual([]);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({
      method: "sendPhoto",
      fields: { chat_id: "42", caption: "Ваш билет A-0001" },
      type: "image/png",
      once: true,
    });
    expect(uploads[0]!.size).toBeGreaterThan(200);
  });

  it("без загрузки файлов текст билета всё равно уходит", async () => {
    const { api, calls } = fakeApi(false);
    const outbox = builderOutbox({
      api,
      notify: async () => {},
      replyHint: "",
      forward: async () => {},
    });
    await outbox.send({
      chatId: "42",
      text: "Ваш билет A-0001",
      media: { kind: "photo", url: "qr:FFT1-ABCDEFGHJKLMNPQRSTUV" },
    });
    expect(calls.map((c) => c.method)).toEqual(["sendMessage"]);
  });
});

describe("отправка своего бота: таблица в сообщении", () => {
  it("таблица уходит моноширинным блоком через entities, со строкой под ней", async () => {
    const { api, calls } = fakeApi();
    const outbox = builderOutbox({
      api,
      notify: async () => {},
      replyHint: "",
      forward: async () => {},
    });
    await outbox.send({ chatId: "42", text: "Цены", mono: "A  1\nБ  2", after: "И ещё 3." });
    expect(calls).toEqual([
      {
        method: "sendMessage",
        payload: expect.objectContaining({
          chat_id: "42",
          text: "Цены\n\nA  1\nБ  2\n\nИ ещё 3.",
          entities: [{ type: "pre", offset: 6, length: 9 }],
        }),
      },
    ]);
  });
});

describe("отправка своего бота: кнопки, правка на месте, меню", () => {
  const outboxFor = (
    answer: (method: string, n: number) => object = () => ({ ok: true, result: {} }),
  ) => {
    const calls: Array<{ method: string; payload: Record<string, unknown> }> = [];
    const api = {
      call: async (method: string, payload: Record<string, unknown>) => {
        calls.push({ method, payload });
        return answer(method, calls.length);
      },
      fileUrl: (p: string) => p,
    } as unknown as TelegramApi;
    const outbox = builderOutbox({
      api,
      notify: async () => {},
      replyHint: "",
      forward: async () => {},
    });
    return { calls, outbox };
  };
  const refuse = (error_code: number, description = "Bad Request") => ({
    ok: false,
    error_code,
    description,
  });

  it("ряды и все виды кнопок уходят так, как их ждёт Telegram", async () => {
    const { calls, outbox } = outboxFor();
    await outbox.send({
      chatId: "1",
      text: "x",
      buttons: [
        { text: "A", data: "g:a", join: false, icon: "12345", style: "success" },
        { text: "B", copy: "CODE", join: true },
        { text: "C", app: "https://e.com", join: false },
      ],
    });
    expect(calls[0]!.payload.reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: "A", callback_data: "g:a", style: "success", icon_custom_emoji_id: "12345" },
          { text: "B", copy_text: { text: "CODE" } },
        ],
        [{ text: "C", web_app: { url: "https://e.com" } }],
      ],
    });
  });

  it("эмодзи Premium не приняли: то же сообщение уходит без эмодзи, один раз", async () => {
    const { calls, outbox } = outboxFor((_, n) =>
      n === 1 ? refuse(400) : { ok: true, result: {} },
    );
    await outbox.send({
      chatId: "1",
      text: "x",
      buttons: [{ text: "A", data: "g:a", icon: "12345" }],
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.payload.reply_markup).toEqual({
      inline_keyboard: [[{ text: "A", callback_data: "g:a" }]],
    });
  });

  it("под вопросом с кнопкой «Поделиться» «Назад» и «Пропустить» стоят своим рядом", async () => {
    const { calls, outbox } = outboxFor();
    await outbox.send({
      chatId: "1",
      text: "x",
      request: { kind: "contact", text: "Поделиться номером", more: ["← Назад", "Пропустить"] },
    });
    expect((calls[0]!.payload.reply_markup as { keyboard: unknown }).keyboard).toEqual([
      [{ text: "Поделиться номером", request_contact: true }],
      [{ text: "← Назад" }, { text: "Пропустить" }],
    ]);
  });

  it("меню под полем ввода: постоянное, с подсказкой", async () => {
    const { calls, outbox } = outboxFor();
    await outbox.send({
      chatId: "1",
      text: "x",
      menu: { rows: [["А", "Б"], ["В"]], hint: "Раздел" },
    });
    expect(calls[0]!.payload.reply_markup).toEqual({
      keyboard: [[{ text: "А" }, { text: "Б" }], [{ text: "В" }]],
      resize_keyboard: true,
      is_persistent: true,
      input_field_placeholder: "Раздел",
    });
  });

  const edit = { chatId: "1", text: "x", edit: { id: 7 } };
  it("правка: текст и фото на месте, без второго сообщения", async () => {
    const { calls, outbox } = outboxFor();
    await outbox.send(edit);
    await outbox.send({ ...edit, media: { kind: "photo", url: "https://e.com/a.jpg" } });
    expect(calls).toMatchObject([
      { method: "editMessageText", payload: { chat_id: "1", message_id: 7, text: "x" } },
      {
        method: "editMessageMedia",
        payload: {
          message_id: 7,
          media: { type: "photo", media: "https://e.com/a.jpg", caption: "x" },
        },
      },
    ]);
  });

  it("правку точно отклонили — приходит новое; ничего не изменилось — тишина", async () => {
    const gone = outboxFor((m) =>
      m === "editMessageText" ? refuse(400, "message to edit not found") : { ok: true, result: {} },
    );
    await gone.outbox.send(edit);
    expect(gone.calls.map((c) => c.method)).toEqual(["editMessageText", "sendMessage"]);
    const same = outboxFor(() => refuse(400, "Bad Request: message is not modified"));
    await same.outbox.send(edit);
    expect(same.calls).toHaveLength(1);
  });

  it("обрыв при правке: дошла ли, неизвестно, второе сообщение не шлём", async () => {
    const lost = outboxFor(() => refuse(500, "timeout"));
    await expect(lost.outbox.send(edit)).rejects.toThrow("editMessageText");
    expect(lost.calls).toHaveLength(1);
  });
});

describe("отправка своего бота: оформление, файлы, место", () => {
  const box = (
    f: ReturnType<typeof fakeApi>,
    files?: Parameters<typeof builderOutbox>[0]["files"],
    slept: number[] = [],
  ) =>
    builderOutbox({
      api: f.api,
      notify: async () => {},
      replyHint: "",
      forward: async () => {},
      sleep: async (ms) => slept.push(ms),
      ...(files ? { files } : {}),
    });
  const KEY = `upload:file/ab/${"1".repeat(24)}`;

  it("пометки уходят entities, а в длинном тексте делятся по кускам", async () => {
    const f = fakeApi();
    const first = "а".repeat(4000);
    await box(f).send({
      chatId: "1",
      text: `${first}\n${"б".repeat(200)}`,
      marks: [{ type: "bold", offset: 3990, length: 21 }],
    });
    expect(f.calls.map((c) => c.payload)).toMatchObject([
      { text: first, entities: [{ type: "bold", offset: 3990, length: 10 }] },
      { entities: [{ type: "bold", offset: 0, length: 10 }] },
    ]);
  });

  it("альбом: у каждого кадра своя подпись с оформлением", async () => {
    const f = fakeApi();
    await box(f).send({
      chatId: "1",
      text: "",
      album: [
        {
          kind: "photo",
          url: "https://x.kz/1.jpg",
          text: "Раз",
          marks: [{ type: "bold", offset: 0, length: 3 }],
        },
        { kind: "video", url: "https://x.kz/2.mp4" },
      ],
    });
    expect(f.calls).toMatchObject([
      {
        method: "sendMediaGroup",
        payload: {
          media: [
            { type: "photo", caption: "Раз", caption_entities: [{ type: "bold" }] },
            { type: "video", media: "https://x.kz/2.mp4" },
          ],
        },
      },
    ]);
  });

  it("загруженный голос идёт файлом один раз, потом по номеру от Telegram", async () => {
    const f = fakeApi();
    f.api.upload = async (method, _f, file, o) => {
      f.uploads.push({ method, fields: {}, type: file.name, size: 0, once: !!o?.once });
      return { ok: true, result: { message_id: 5, voice: { file_id: "V1" } } };
    };
    let known: string | null = null;
    const files = {
      open: async () => (known ? { fileId: known } : { data: new Blob(["x"]), name: "привет.ogg" }),
      sent: async (_u: string, _k: string, id: string) => void (known = id),
    };
    const msg = { chatId: "1", text: "", media: { kind: "voice" as const, url: `${KEY}.ogg` } };
    expect(await box(f, files).send(msg)).toMatchObject({ ids: [5] });
    await box(f, files).send(msg);
    expect(f.uploads).toMatchObject([{ method: "sendVoice", type: "привет.ogg", once: true }]);
    expect(f.calls).toMatchObject([{ method: "sendVoice", payload: { voice: "V1" } }]);
  });

  it("файл пропал: клиент всё равно получает текст с кнопками", async () => {
    const f = fakeApi();
    await box(f, { open: async () => ({ missing: true }), sent: async () => {} }).send({
      chatId: "1",
      text: "Прайс",
      media: { kind: "document", url: `${KEY}.pdf` },
      buttons: [{ text: "Дальше", data: "g:a" }],
    });
    expect(f.calls).toMatchObject([
      {
        method: "sendMessage",
        payload: { text: "Прайс", reply_markup: { inline_keyboard: [[{}]] } },
      },
    ]);
  });

  it("место с адресом, просто точка, контакт", async () => {
    const f = fakeApi();
    const o = box(f);
    await o.send({
      chatId: "1",
      text: "",
      place: { lat: 1, lng: 2, title: "Кафе", address: "Абая" },
    });
    await o.send({ chatId: "1", text: "", place: { lat: 1, lng: 2 } });
    await o.send({ chatId: "1", text: "", contact: { phone: "+7701", name: "Ая" } });
    expect(f.calls).toMatchObject([
      {
        method: "sendVenue",
        payload: { latitude: 1, longitude: 2, title: "Кафе", address: "Абая" },
      },
      { method: "sendLocation", payload: { latitude: 1, longitude: 2 } },
      { method: "sendContact", payload: { phone_number: "+7701", first_name: "Ая" } },
    ]);
  });

  it("«печатает…» до сообщения и не дольше 10 секунд за событие, закрепление после", async () => {
    const f = fakeApi();
    f.api.call = async (method, payload) => {
      f.calls.push({ method, payload });
      return { ok: true, result: { message_id: 9 } as never };
    };
    const slept: number[] = [];
    const o = box(f, undefined, slept);
    await o.send({ chatId: "1", text: "а", typing: 5, pin: true });
    await o.send({ chatId: "1", text: "б", typing: 5 });
    await o.send({ chatId: "1", text: "в", typing: 5 });
    expect(slept).toEqual([5000, 5000]);
    expect(f.calls.map((c) => c.method)).toEqual([
      "sendChatAction",
      "sendMessage",
      "pinChatMessage",
      "sendChatAction",
      "sendMessage",
      "sendMessage",
    ]);
    expect(f.calls[2]!.payload).toMatchObject({ message_id: 9, disable_notification: true });
    await o.erase!("1", [9, 10]);
    expect(f.calls.at(-1)).toEqual({
      method: "deleteMessages",
      payload: { chat_id: "1", message_ids: [9, 10] },
    });
  });
});
