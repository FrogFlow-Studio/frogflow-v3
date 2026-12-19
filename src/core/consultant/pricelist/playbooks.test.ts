import { describe, expect, it } from "vitest";
import { DEFAULT_PLAYBOOKS, PLAYBOOK_IDS, pickPlaybook, playbookNote } from "./playbooks";
import { planTurn } from "./policy";

const pick = (text: string, extra: Partial<Parameters<typeof pickPlaybook>[0]> = {}) =>
  pickPlaybook({ text, plan: planTurn(text), ...extra });

describe("pickPlaybook: одна карточка на ход", () => {
  it.each([
    ["Пришёл бракованный комплект", "complaint"],
    ["Нужно оптом для гостиницы", "wholesale"],
    ["Дороговато", "expensive"],
    ["Ок, подумаю", "think"],
    ["А фото есть?", "photo"],
    ["Какой размер на кровать 160?", "size"],
    ["Доставка в Астану сколько?", "delivery"],
    ["[комментарий под публикацией] Цена?", "comment"],
  ])("«%s» → %s", (text, id) => expect(pick(text)).toBe(id));

  it("Россия: доставка и цены из России — карточка «Россия и рубли»", () => {
    expect(pick("Сколько доставка?", { profile: { country: "Россия" } })).toBe("russia");
    expect(pick("цена в рублях?", { rubles: true })).toBe("russia");
  });

  it("сторис: короткая реакция — карточка сторис", () => {
    expect(pick("🔥", { story: true })).toBe("story");
    expect(pick("🔥")).toBeNull();
  });

  it("вопрос о возврате до покупки — не жалоба", () => {
    expect(pick("А можно вернуть, если не подойдёт?")).not.toBe("complaint");
  });

  it("просьба человека и обычный вопрос — без карточки", () => {
    expect(pick("Консультант")).toBeNull();
    expect(pick("Какая плотность?")).toBeNull();
  });
});

describe("playbookNote", () => {
  it("по умолчанию — наш текст с названием", () => {
    const note = playbookNote("expensive");
    expect(note).toContain("Сценарий «Дорого»");
    expect(note).toContain(DEFAULT_PLAYBOOKS.expensive);
  });
  it("своя карточка магазина заменяет нашу, пустая — выключает", () => {
    expect(playbookNote("expensive", { expensive: "Предложите рассрочку Kaspi." })).toContain(
      "Предложите рассрочку Kaspi.",
    );
    expect(playbookNote("expensive", { expensive: "  " })).toBeNull();
    expect(playbookNote(null)).toBeNull();
  });
  it("у каждой карточки есть текст, и он короткий", () => {
    for (const id of PLAYBOOK_IDS) {
      const words = DEFAULT_PLAYBOOKS[id].split(/\s+/).length;
      expect(words, id).toBeGreaterThan(20);
      expect(words, id).toBeLessThan(120);
    }
  });
});
