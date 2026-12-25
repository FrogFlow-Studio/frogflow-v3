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
