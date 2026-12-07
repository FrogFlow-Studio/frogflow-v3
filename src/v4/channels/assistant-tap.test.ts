import { describe, expect, it } from "vitest";
import { assistantButtons, assistantTap } from "./dispatch.server";

/** Кнопки «Да»/«Нет» помощника несут номер предложения (21.8, 098). */
describe("кнопки помощника", () => {
  it("номер едет в кнопке и читается обратно; старые кнопки без номера — как слово", () => {
    const [yes, no] = assistantButtons("kk", 42);
    expect(yes).toEqual({ label: "Иә", data: "v4a:yes:42" });
    expect(no).toEqual({ label: "Жоқ", data: "v4a:no:42" });
    expect(assistantTap(yes!.data)).toEqual({ text: "yes", id: 42 });
    expect(assistantTap("v4a:no")).toEqual({ text: "no" });
    expect(assistantTap("v4a:yes:abc")).toBeNull();
    expect(assistantTap("offer:1")).toBeNull();
    expect(assistantButtons("ru", 0)[0]!.data).toBe("v4a:yes");
  });
});
