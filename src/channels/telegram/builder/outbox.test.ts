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
