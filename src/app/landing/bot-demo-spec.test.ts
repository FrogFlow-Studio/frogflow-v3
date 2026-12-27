import { describe, expect, it } from "vitest";
import { SUPPORTED_LOCALES } from "@/core/i18n/locale";
import { phoneSession } from "@/core/builder/sim/phone";
import { DEMO_BOTS, demoSpec } from "./bot-demo-spec";

describe("проба бота на странице конструктора", () => {
  it("места владельца заполнены на языке страницы, скобок не видно", () => {
    for (const l of SUPPORTED_LOCALES)
      for (const id of DEMO_BOTS) {
        const spec = JSON.stringify(demoSpec(id, l, "Demo"));
        expect(spec, `${id}.${l}`).not.toMatch(/[‹›]/);
      }
  });

  it("билет: клиент покупает, владелец подтверждает деньги, клиент получает билет", async () => {
    for (const l of SUPPORTED_LOCALES) {
      const s = phoneSession(demoSpec("tickets", l, "Demo"), { lang: l });
      await s.start();
      await s.press(s.buttons()[0]!);
      await s.press(s.buttons()[0]!);
      await s.say("Demo");
      await s.contact();
      await s.press(s.buttons()[0]!);
      const note = [...s.lines()].reverse().find((x) => x.from === "owner");
      if (note?.from !== "owner") throw new Error(`${l}: владельцу ничего не пришло`);
      const yes = note.note.buttons![0]!;
      const after = await s.owner((yes as { data: string }).data);
      expect(
        after.some((x) => x.from === "bot" && x.msg.media?.url.startsWith("qr:")),
        l,
      ).toBe(true);
    }
  });
});
