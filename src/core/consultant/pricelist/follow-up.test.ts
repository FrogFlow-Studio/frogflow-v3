import { describe, expect, it } from "vitest";
import type { ConsultantProduct } from "./catalog";
import {
  customerClosed,
  followUpProduct,
  followUpText,
  isFollowUpCandidate,
  modelName,
  recentWithFollowUp,
} from "./follow-up";

/** Одно напоминание пропавшему покупателю — в окне Instagram, не ночью (перенос тестов v1). */
const zeroTwist: ConsultantProduct = {
  id: "zt",
  name: "Uchino Полотенце махровое Zero Twist, 70x140, цвет белый",
  category: "Zero Twist",
  size: "70x140",
  colors: ["белый"],
  price_kzt: 55000,
  stock: true,
};
const now = new Date("2026-09-25T08:00:00Z"); // 13:00 по Алматы
const hoursAgo = (h: number) => new Date(now.getTime() - h * 60 * 60 * 1000).toISOString();
const base = {
  last_product_ids: ["zt"],
  last_reply_at: hoursAgo(4),
  recent: [
    { role: "customer" as const, text: "Сколько стоит полотенце?" },
    { role: "assistant" as const, text: "Zero Twist 70х140 - 55 000 ₸, есть белый." },
  ],
};

describe("текст напоминания", () => {
  it("модель без размера и цвета", () => {
    expect(modelName(zeroTwist.name)).toBe("Uchino Полотенце махровое Zero Twist");
    expect(modelName("BOVI КПБ Soho (1 подод 140x200, 1 наволочка 50x75), цвет 275")).toBe(
      "BOVI КПБ Soho",
    );
    expect(followUpText(base, [zeroTwist])).toBe(
      "Остались вопросы по Uchino Полотенце махровое Zero Twist? Подскажу по размеру, цвету или доставке.",
    );
  });

  it("на языке покупателя: kk, en, uz; по умолчанию — русский", () => {
    expect(followUpText(base, [zeroTwist], "kk")).toBe(
      "Uchino Полотенце махровое Zero Twist бойынша сұрақтарыңыз қалды ма? Өлшемі, түсі не жеткізу туралы айтып беремін.",
    );
    expect(followUpText(base, [zeroTwist], "en")).toBe(
      "Any questions left about Uchino Полотенце махровое Zero Twist? I can help with the size, color or delivery.",
    );
    expect(followUpText(base, [zeroTwist], "uz")).toContain("bo‘yicha savollaringiz qoldimi?");
    expect(followUpText(base, [zeroTwist], "ru")).toBe(followUpText(base, [zeroTwist]));
  });

  it("товара из выдачи уже нет в прайсе — напоминания нет", () => {
    expect(followUpText(base, [])).toBeNull();
  });
});

/** BOVI 18.12: две трети напоминаний называли первый товар поиска, а не обсуждаемый. */
describe("о каком товаре напоминать", () => {
  const topper: ConsultantProduct = {
    ...zeroTwist,
    id: "tp",
    name: "Uchino Простынь натяжная на топпер, 160x200, цвет белый",
    category: "Простыни",
  };
  const pip: ConsultantProduct = {
    ...zeroTwist,
    id: "pip",
    name: "Bedding House PIP полотенце банное, 70x140, цвет бежевый",
    category: "PIP",
  };
  const catalog = [topper, zeroTwist, pip];

  it("товар из ответа бота, а не первый из поиска", () => {
    const state = {
      ...base,
      last_product_ids: ["tp", "pip"],
      recent: [
        { role: "assistant" as const, text: "Есть подешевле: Bedding House PIP, 30 000 ₸." },
      ],
    };
    expect(followUpProduct(state, catalog)?.id).toBe("pip");
    expect(followUpText(state, catalog)).toContain("Bedding House PIP");
  });

  it("марка магазина товар не выдаёт: «Uchino» есть у всех", () => {
    const state = {
      ...base,
      last_product_ids: ["tp", "zt"],
      recent: [{ role: "assistant" as const, text: "Uchino есть разные, что именно ищете?" }],
    };
    expect(followUpProduct(state, catalog)).toBeUndefined();
  });

  it("бот не называл товар из выдачи — напоминания нет", () => {
    const state = {
      ...base,
      last_product_ids: ["tp"],
      recent: [{ role: "assistant" as const, text: "Матрасы есть от 180 000 ₸, какой размер?" }],
    };
    expect(followUpText(state, catalog)).toBeNull();
  });
});

/** BOVI 18.12: каждое пятое напоминание уходило после «нет, спасибо». */
describe("покупатель закрыл разговор", () => {
  it("отказ, благодарность, «дорого», «подумаю» — напоминания нет", () => {
    for (const text of [
      "Нет спасибо!",
      "пока обожду",
      "Дороговато",
      "Ок, спасибо",
      "Подумаю",
      "Рахмет",
      "No thanks",
    ]) {
      expect(customerClosed(text), text).toBe(true);
      const state = { ...base, recent: [{ role: "customer" as const, text }, base.recent[1]!] };
      expect(followUpText(state, [zeroTwist]), text).toBeNull();
    }
  });

  it("вопрос или новая просьба — не закрытие", () => {
    expect(customerClosed("Спасибо, а 160 есть?")).toBe(false);
    expect(customerClosed("Хочу белое полотенце")).toBe(false);
    expect(customerClosed("Нормально")).toBe(false);
    // Согласие купить — не отказ.
    expect(customerClosed("Хорошо, беру")).toBe(false);
    expect(customerClosed("Ок давайте закажу")).toBe(false);
    expect(customerClosed(undefined)).toBe(false);
  });
});

describe("кому напоминать", () => {
  it("разговор о товаре, тишина 4 часа — да", () => {
    expect(isFollowUpCandidate(base, now, false)).toBe(true);
  });

  it("рано, поздно (окно Instagram), ночью, на паузе, после передачи — нет", () => {
    expect(isFollowUpCandidate({ ...base, last_reply_at: hoursAgo(1) }, now, false)).toBe(false);
    expect(isFollowUpCandidate({ ...base, last_reply_at: hoursAgo(23.5) }, now, false)).toBe(false);
    expect(isFollowUpCandidate(base, now, true)).toBe(false);
    // Передача менеджеру в v2 — пауза диалога.
    expect(isFollowUpCandidate({ ...base, paused_until: hoursAgo(-8) }, now, false)).toBe(false);
    expect(isFollowUpCandidate({ ...base, last_product_ids: [] }, now, false)).toBe(false);
  });

  it("одно напоминание на одну паузу", () => {
    expect(isFollowUpCandidate({ ...base, followup_for: base.last_reply_at }, now, false)).toBe(
      false,
    );
    // Отметка v1 у диалога до переезда тоже считается.
    expect(isFollowUpCandidate({ ...base, v2_followup_for: base.last_reply_at }, now, false)).toBe(
      false,
    );
  });
});

describe("история", () => {
  it("напоминание — к последней реплике бота, роли чередуются", () => {
    const recent = recentWithFollowUp(
      {
        recent: [
          { role: "customer", text: "Сколько стоит Zero Twist?" },
          { role: "assistant", text: "55 000 ₸." },
        ],
      },
      "Остались вопросы?",
    );
    expect(recent).toEqual([
      { role: "customer", text: "Сколько стоит Zero Twist?" },
      { role: "assistant", text: "55 000 ₸.\n\nОстались вопросы?" },
    ]);
  });
});
