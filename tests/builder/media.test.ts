import { describe, expect, it } from "vitest";
import { templateSpec } from "@/core/builder/build/templates";
import { addStep } from "@/core/builder/build/palette";
import { checkSpec } from "@/core/builder/check";
import {
  addCard,
  moveAlbum,
  moveCard,
  parsePlace,
  removeCard,
  setAlbum,
  setCaption,
  setCard,
  setMedia,
  setPlace,
  textSize,
} from "@/core/builder/build/media";
import type { BotSpec } from "@/core/builder/spec";
import { parseUpload, previewUrl } from "@/core/builder/spec/files";
import { quoteLines, wrapWith } from "@/app/admin/builder/text-tools";

const o = { utcOffset: "+05:00" };
const blank = () => templateSpec("blank", { locale: "ru", name: "Мой бот", ...o });
const hello = (s: BotSpec) => s.steps.hello as Record<string, unknown>;
const pic = (n: number) => ({ kind: "photo" as const, url: `https://x.kz/${n}.jpg` });

describe("файлы сообщения", () => {
  it("альбом: порядок, подпись, один оставшийся кадр становится просто фото", () => {
    let s = setAlbum(blank(), "hello", [pic(1), pic(2), pic(3)])!;
    s = moveAlbum(s, "hello", 2, 0)!;
    s = setCaption(s, "hello", 0, "ru", "Третье")!;
    expect(hello(s).album).toMatchObject([{ url: pic(3).url }, pic(1), pic(2)]);
    expect(checkSpec(s).ok).toBe(true);
    s = setAlbum(s, "hello", [pic(1)])!;
    expect(hello(s)).toMatchObject({ media: pic(1) });
    expect(hello(s)).not.toHaveProperty("album");
    expect(hello(setMedia(s, "hello", null)!)).not.toHaveProperty("media");
  });
  it("чужое и опасное не берёт", () => {
    expect(setMedia(blank(), "hello", { kind: "photo", url: "http://x.kz/1.jpg" })).toBeNull();
    expect(parseUpload("upload:img/../secret.png")).toBeNull();
    expect(previewUrl(`upload:img/ab-1/${"0".repeat(24)}.jpg`)).toBe(
      `/api/img/ab-1/${"0".repeat(24)}.jpg`,
    );
  });
  it("карточки: добавить, переставить, убрать, последнюю не убрать", () => {
    const r = addStep(blank(), "hello", "button:new", "cards", o)!;
    let s = addCard(r.spec, r.id)!;
    s = setCard(s, r.id, 2, { lang: "ru", text: "Третья" })!;
    s = moveCard(s, r.id, 2, 0)!;
    s = removeCard(s, r.id, 1)!;
    s = removeCard(s, r.id, 1)!;
    expect((s.steps[r.id] as { items: unknown[] }).items).toHaveLength(1);
    expect(s.steps[r.id]).toMatchObject({ items: [{ text: { ru: "Третья" } }] });
    expect(removeCard(s, r.id, 0)).toBeNull();
  });
});

describe("точка на карте из ссылки", () => {
  it.each([
    ["43.238949, 76.889709"],
    ["https://www.google.com/maps/place/X/@43.1,76.1,17z/data=!3d43.238949!4d76.889709"],
    ["https://www.google.com/maps?q=43.238949,76.889709"],
    ["https://2gis.kz/almaty/geo/9430/76.889709%2C43.238949"],
    ["https://yandex.kz/maps/?ll=76.889709%2C43.238949&z=16"],
  ])("%s", (raw) => expect(parsePlace(raw)).toEqual({ lat: 43.238949, lng: 76.889709 }));
  it("короткую ссылку честно не понимает", () => {
    expect(parsePlace("https://maps.app.goo.gl/abc")).toBeNull();
    expect(parsePlace("143, 76")).toBeNull();
    const r = addStep(blank(), "hello", "button:new", "place", o)!;
    expect(setPlace(r.spec, r.id, "ерунда")).toBeNull();
    expect(setPlace(r.spec, r.id, "42.3, 69.6")!.steps[r.id]).toMatchObject({
      lat: 42.3,
      lng: 69.6,
    });
  });
});

describe("кнопки оформления", () => {
  it("оборачивает выделенное, пробелы оставляет снаружи, второе нажатие снимает", () => {
    const on = wrapWith("скидка до  пятницы ", 6, 10, "**", "слова");
    expect(on.value).toBe("скидка **до**  пятницы ");
    expect(wrapWith(on.value, on.from, on.to, "**", "слова").value).toBe("скидка до  пятницы ");
    expect(wrapWith("", 0, 0, "__", "слова").value).toBe("__слова__");
  });
  it("цитата ставится на целые строки и снимается", () => {
    const on = quoteLines("раз\nдва\nтри", 1, 5);
    expect(on.value).toBe("> раз\n> два\nтри");
    expect(quoteLines(on.value, on.from, on.to).value).toBe("раз\nдва\nтри");
  });
  it("счётчик не считает знаки оформления", () => {
    const step = { type: "message", text: { ru: "" }, media: pic(1) } as never;
    expect(textSize(step, "**abc**")).toEqual({ used: 3, max: 1024 });
  });
});
