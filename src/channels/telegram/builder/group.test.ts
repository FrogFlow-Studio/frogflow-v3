import { describe, expect, it } from "vitest";
import { groupReply } from "./group";

describe("ответ своего бота в группе", () => {
  it("кнопка ведёт в личку с ботом, ответ — на команду, текст на языке участника", () => {
    expect(
      groupReply({ chatId: -1, messageId: 5, languageCode: "en", username: "@club_bot" }),
    ).toEqual({
      chat_id: -1,
      text: "I'll reply in private so the whole group doesn't see your details.",
      reply_parameters: { message_id: 5, allow_sending_without_reply: true },
      reply_markup: {
        inline_keyboard: [
          [{ text: "💬 Message me privately", url: "https://t.me/club_bot?start=g" }],
        ],
      },
    });
  });

  it("команду другому боту и бот без имени пропускает", () => {
    expect(
      groupReply({ chatId: -1, messageId: 5, mention: "other_bot", username: "club_bot" }),
    ).toBeNull();
    expect(
      groupReply({ chatId: -1, messageId: 5, mention: "Club_Bot", username: "club_bot" }),
    ).not.toBeNull();
    expect(groupReply({ chatId: -1, messageId: 5, username: undefined })).toBeNull();
  });
});
