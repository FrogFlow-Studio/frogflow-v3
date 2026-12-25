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
    const outbox = builderOutbox({ api, notify: async () => {} });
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
    const outbox = builderOutbox({ api, notify: async () => {} });
    await outbox.send({
      chatId: "42",
      text: "Ваш билет A-0001",
      media: { kind: "photo", url: "qr:FFT1-ABCDEFGHJKLMNPQRSTUV" },
    });
    expect(calls.map((c) => c.method)).toEqual(["sendMessage"]);
  });
});
