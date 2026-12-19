import { describe, expect, it } from "vitest";
import { CHAT_KEEP, cleanChat } from "./chat";

describe("разговор с помощником на сервере: проверка перед записью и после чтения", () => {
  it("оставляет последние 40 реплик и только известные поля", () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ role: "user", text: `#${i}`, extra: 1 }));
    const out = cleanChat(many, "admin");
    expect(out).toHaveLength(CHAT_KEEP);
    expect(out[0]).toEqual({ role: "user", text: "#10" });
  });

  it("чужие роли, мусор и пустые реплики отбрасываются", () => {
    expect(cleanChat("нет", "admin")).toEqual([]);
    expect(
      cleanChat(
        [
          { role: "system", text: "x" },
          null,
          { role: "assistant", text: "" },
          { role: "user", text: "ок" },
        ],
        "admin",
      ),
    ).toEqual([{ role: "user", text: "ок" }]);
  });

  it("блоки проверяются заново: ссылка на чужую панель или наружу не проходит", () => {
    const [m] = cleanChat(
      [
        {
          role: "assistant",
          text: "Вот",
          blocks: [
            { type: "link", label: "Скидки", href: "/admin/discounts" },
            { type: "link", label: "Вне", href: "https://evil.example" },
            { type: "link", label: "Пульт", href: "/operator/clients" },
          ],
        },
      ],
      "admin",
    );
    expect(m!.blocks).toEqual([{ type: "link", label: "Скидки", href: "/admin/discounts" }]);
  });

  it("«Да» только с известным видом; кнопки отмены — id и подпись", () => {
    const [m] = cleanChat(
      [
        {
          role: "assistant",
          text: "Удалю",
          yes: { id: "p1", kind: "delete", summary: "промокод" },
          undo: [{ id: "u1", label: "Скидки", junk: true }, { label: "без id" }],
        },
        { role: "assistant", text: "x", yes: { id: "p2", kind: "launch" } },
      ],
      "admin",
    );
    expect(m).toEqual({
      role: "assistant",
      text: "Удалю",
      yes: { id: "p1", kind: "delete", summary: "промокод" },
      undo: [{ id: "u1", label: "Скидки" }],
    });
  });
});
