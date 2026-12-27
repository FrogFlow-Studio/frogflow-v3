import { describe, expect, it } from "vitest";
import type { TelegramUpdate } from "../types";
import { parseBuilderUpdate } from "./update";

const msg = (text: string) =>
  ({
    update_id: 1,
    message: {
      message_id: 1,
      date: 0,
      chat: { id: 222, type: "private" },
      from: { id: 222, is_bot: false, first_name: "Дана" },
      text,
    },
  }) as unknown as TelegramUpdate;

describe("разбор команд своего бота", () => {
  it("/start с хвостом ссылки отдаёт его движку", () => {
    expect(parseBuilderUpdate(msg("/start r_111"))).toMatchObject({
      type: "event",
      inbound: { kind: "command", command: "start", arg: "r_111" },
    });
  });

  it("без хвоста и с чужими знаками хвоста нет", () => {
    const plain = parseBuilderUpdate(msg("/start"));
    const odd = parseBuilderUpdate(msg("/start <script>"));
    expect(plain).toMatchObject({ inbound: { kind: "command", command: "start" } });
    expect(odd).toMatchObject({ inbound: { kind: "command", command: "start" } });
    for (const p of [plain, odd])
      expect((p as { inbound: object }).inbound).not.toHaveProperty("arg");
  });
});

const group = (text: string, isBot = false) =>
  ({
    update_id: 2,
    message: {
      message_id: 77,
      date: 0,
      chat: { id: -100500, type: "supergroup" },
      from: { id: 222, is_bot: isBot, first_name: "Дана", language_code: "kk" },
      text,
    },
  }) as unknown as TelegramUpdate;

describe("свой бот в группе", () => {
  it("команда в группе не уходит в движок, а становится просьбой ответить лично", () => {
    expect(parseBuilderUpdate(group("/start@club_bot"))).toEqual({
      type: "group_command",
      chatId: -100500,
      messageId: 77,
      from: 222,
      mention: "club_bot",
      languageCode: "kk",
    });
  });

  it("обычное сообщение группы отдельно от разговоров, сообщения ботов бот не читает", () => {
    expect(parseBuilderUpdate(group("привет всем"))).toMatchObject({
      type: "group_text",
      text: "привет всем",
    });
    expect(parseBuilderUpdate(group("/start", true))).toBeNull();
  });
});

describe("нажатие кнопки", () => {
  const press = (message: object) =>
    ({
      update_id: 3,
      callback_query: {
        id: "q",
        from: { id: 222, is_bot: false, first_name: "Дана" },
        data: "g:price",
        message: { message_id: 7, date: 0, chat: { id: 222, type: "private" }, ...message },
      },
    }) as unknown as TelegramUpdate;

  it("движок узнаёт, под каким сообщением нажали и есть ли в нём фото", () => {
    expect(parseBuilderUpdate(press({ text: "x" }))).toMatchObject({
      inbound: { kind: "callback", data: "g:price", message: { id: 7, media: false } },
    });
    expect(parseBuilderUpdate(press({ photo: [{ file_id: "a" }] }))).toMatchObject({
      inbound: { message: { id: 7, media: true } },
    });
  });
});

describe("файлы от клиента", () => {
  const sent = (more: object) =>
    parseBuilderUpdate({
      ...msg(""),
      message: { ...msg("").message, text: undefined, ...more },
    } as unknown as TelegramUpdate);

  it("голос, кружок, видео и звук приходят файлом со своим видом", () => {
    for (const kind of ["voice", "video_note", "video", "audio"])
      expect(sent({ [kind]: { file_id: "f1" } })).toMatchObject({
        inbound: { kind: "file", file: { id: "f1", kind } },
      });
  });

  it("ответы со страницы анкеты доходят до движка строкой", () => {
    const data = JSON.stringify({ answers: { name: "Асель" } });
    expect(sent({ web_app_data: { data, button_text: "Открыть" } })).toMatchObject({
      inbound: { kind: "web_app", data },
    });
  });
});
