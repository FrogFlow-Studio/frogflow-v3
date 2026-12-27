import { describe, expect, it } from "vitest";
import { moveButton, setButtonStyle, setButtonText } from "@/core/builder/build/buttons";
import { blanks } from "@/core/builder/build/edit";
import { setText } from "@/core/builder/build/screen";
import { hardIssues } from "@/core/builder/build/issues";
import { addStep, type StepKind } from "@/core/builder/build/palette";
import { templateSpec } from "@/core/builder/build/templates";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { simChat, type SimChat } from "./sim";

/**
 * Экзамен конструктора: бот, как у организатора вечеринок (меню «Ближайшая вечеринка», «Купить
 * билет», «О проекте», «Где проходит», «Розыгрыш», «Связаться»). Сначала готовый пример, потом то
 * же меню руками с пустого листа теми же действиями, что и на экране.
 */
const o = { locale: "ru" as const, name: "Ночь", utcOffset: "+05:00" };
const fill = (spec: BotSpec): BotSpec =>
  JSON.parse(
    JSON.stringify(spec)
      .replace(/‹@channel›/g, "@night_test")
      .replace(/‹[^›]*›/g, "Полночь"),
  ) as BotSpec;
const texts = (m: Array<{ text?: string | undefined }>) => m.map((x) => x.text ?? "").join("\n");
const contact = (chat: SimChat) =>
  chat.event({ kind: "contact", phone: "+77010000000", own: true });

async function buy(chat: SimChat) {
  await chat.press("Купить билет");
  await chat.send("Аля");
  await contact(chat);
  await chat.press("Перевод сделан");
  return chat.owner("own:paid:1");
}

describe("готовый бот «Вечеринки»", () => {
  const spec = fill(templateSpec("party", o));

  it("проходит проверку, незаполненного нет", () => {
    expect(hardIssues(spec)).toEqual([]);
    expect(checkSpec(spec)).toMatchObject({ ok: true });
    expect(blanks(spec)).toEqual({ steps: [], tables: [] });
  });

  it("билет: афиша, оплата, «Деньги пришли», QR и гость в таблице", async () => {
    const chat = simChat(spec);
    const [menu] = await chat.command("start");
    expect(menu!.buttons!.map((b) => b.text)).toEqual([
      "Ближайшая вечеринка",
      "О проекте",
      "Где проходит",
      "Розыгрыш",
      "Связаться",
    ]);
    expect(texts(await chat.press("Ближайшая вечеринка"))).toContain("Билет 5000 ₸");
    await buy(chat);
    expect(texts(chat.outbox.sent)).toContain("Ждём вас!");
    expect(await chat.store.listRows("guests")).toMatchObject([
      { event: "Полночь", name: "Аля", phone: "+77010000000" },
    ]);
  });

  it("розыгрыш: только подписчик и только один раз", async () => {
    const chat = simChat(spec);
    chat.outbox.member = () => false;
    await chat.command("start");
    expect(texts(await chat.press("Розыгрыш"))).toContain("участвуют подписчики");
    chat.outbox.member = () => true;
    await chat.press("Проверить подписку");
    await chat.send("Аля");
    expect(texts(await contact(chat))).toContain("Вы участвуете!");
    await chat.command("start");
    expect(texts(await chat.press("Розыгрыш"))).toContain("Вы участвуете!");
    expect(await chat.store.listRows("raffle")).toHaveLength(1);
  });
});

describe("то же меню руками с пустого листа", () => {
  /** Кнопка меню и шаги за ней: владелец жмёт «+ Кнопка», выбирает вид шага и пишет подпись. */
  function item(spec: BotSpec, label: string, kinds: StepKind[]) {
    let [cur, after, slot] = [spec, spec.start, "button:new"];
    const ids: string[] = [];
    for (const kind of kinds) {
      const r = addStep(cur, after, slot, kind, o)!;
      expect(r, kind).not.toBeNull();
      [cur, after, slot] = [r.spec, r.last, r.lastSlot];
      ids.push(r.id);
    }
    const i = menu(cur).findIndex((b) => b.go === ids[0]);
    return { spec: setButtonText(cur, cur.start, i, "ru", label)!, ids };
  }
  const menu = (spec: BotSpec) =>
    (spec.steps[spec.start] as { buttons: Array<{ text: { ru: string }; go?: string }> }).buttons;
  const at = (spec: BotSpec, label: string) => menu(spec).findIndex((b) => b.text.ru === label);

  function build() {
    let spec = templateSpec("blank", o);
    spec = setText(spec, spec.start, "ru", "Привет! Это Полночь.")!;
    const next = item(spec, "Ближайшая вечеринка", ["cards_table"]);
    const buy = item(next.spec, "Купить билет", ["ask", "phone", "transfer", "ticket"]);
    const about = item(buy.spec, "О проекте", ["message"]);
    const place = item(about.spec, "Где проходит", ["place"]);
    const draw = item(place.spec, "Розыгрыш", ["phone", "save", "message"]);
    spec = setButtonText(
      draw.spec,
      draw.spec.start,
      menu(draw.spec).length - 1,
      "ru",
      "Связаться",
    )!;
    spec = setButtonStyle(spec, spec.start, at(spec, "Купить билет"), "success")!;
    spec = setText(spec, draw.ids[2]!, "ru", "Вы участвуете!")!;
    // «О проекте» и «Где проходит» стоят рядом, как у PULSE.
    const row = moveButton(spec, spec.start, at(spec, "Где проходит"), {
      at: at(spec, "О проекте"),
      after: true,
    })!;
    return fill(row.spec);
  }

  it("меню то же, бот запускается", () => {
    const spec = build();
    expect(menu(spec).map((b) => b.text.ru)).toEqual([
      "Ближайшая вечеринка",
      "Купить билет",
      "О проекте",
      "Где проходит",
      "Розыгрыш",
      "Связаться",
    ]);
    expect(menu(spec)[1]).toMatchObject({ style: "success" });
    expect(menu(spec)[3]).toMatchObject({ join: true });
    expect(hardIssues(spec)).toEqual([]);
    expect(checkSpec(spec)).toMatchObject({ ok: true });
  });

  it("билет выдаётся после «Деньги пришли», розыгрыш пишет участника", async () => {
    const chat = simChat(build());
    await chat.command("start");
    await buy(chat);
    expect(chat.outbox.sent.some((m) => m.media)).toBe(true);
    await chat.command("start");
    await chat.press("Розыгрыш");
    expect(texts(await contact(chat))).toContain("Вы участвуете!");
  });
});
