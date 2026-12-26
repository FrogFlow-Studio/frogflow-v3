import { describe, expect, it } from "vitest";
import { simChat } from "@/core/builder/sim/chat";
import { phoneSession } from "@/core/builder/sim/phone";
import { validateSpec, type BotSpec } from "@/core/builder/spec";
import { buttonRows } from "@/core/builder/spec/buttons";
import { checkSpec } from "@/core/builder/check";

const ru = (text: string) => ({ ru: text });
type Msg = Extract<BotSpec["steps"][string], { type: "message" }>;

/** Меню с разделами; части подменяются в тесте. */
const bot = (menu: Partial<Msg> = {}, more: Partial<BotSpec> = {}): BotSpec => ({
  specVersion: 1,
  bot: { name: "Клуб", languages: ["ru"], defaultLanguage: "ru" },
  tables: {},
  start: "hello",
  steps: {
    hello: {
      type: "message",
      text: ru("Привет"),
      buttons: [
        { text: ru("Цены"), go: "price" },
        { text: ru("О нас"), go: "about" },
      ],
      ...menu,
    },
    price: {
      type: "message",
      text: ru("Цены: 100"),
      buttons: [
        { text: ru("Подробнее"), go: "more" },
        { text: ru("Назад"), back: true },
      ],
    },
    more: {
      type: "message",
      text: ru("Подробно"),
      buttons: [
        { text: ru("Назад"), back: true },
        { text: ru("В начало"), go: "hello" },
      ],
    },
    about: { type: "message", text: ru("Мы клуб"), next: "hello" },
    ...more.steps,
  },
  ...Object.fromEntries(Object.entries(more).filter(([k]) => k !== "steps")),
});

const codes = (spec: BotSpec) => {
  const r = validateSpec(spec);
  return r.ok ? [] : r.issues.map((i) => i.code);
};
const texts = (out: Array<{ text: string }>) => out.map((m) => m.text);

describe("ряды кнопок", () => {
  const b = (text: string, join?: boolean) => ({ text, ...(join ? { join } : {}) });
  const shape = (rows: Array<Array<{ text: string }>>) =>
    rows.map((r) => r.map((x) => x.text).join(""));

  it("ряды любой длины по отметке «в одном ряду с прошлой», без неё по числу столбцов", () => {
    expect(shape(buttonRows([b("a"), b("b", true), b("c"), b("d")], 3))).toEqual(["ab", "c", "d"]);
    expect(shape(buttonRows([b("a"), b("b"), b("c")], 2))).toEqual(["ab", "c"]);
    expect(shape(buttonRows([b("a"), b("b")]))).toEqual(["a", "b"]);
  });

  it("в ряду не больше восьми: больше Telegram не принимает", () => {
    const many = Array.from({ length: 10 }, (_, i) => b(String(i), i > 0));
    expect(shape(buttonRows(many))).toEqual(["01234567", "89"]);
  });

  it("скрытая по условию кнопка не перекидывает соседей в чужой ряд", async () => {
    const spec = bot({
      buttons: [
        { text: ru("Цены"), go: "price" },
        { text: ru("Клубная"), go: "about", when: { var: "vip", op: "eq", value: "yes" } },
        { text: ru("О нас"), go: "about", join: true },
        { text: ru("Я в клубе"), go: "hello", set: { as: "vip", value: "yes" } },
      ],
    });
    expect(codes(spec)).toEqual([]);
    const chat = simChat(spec);
    const [first] = await chat.command("start");
    expect(shape(buttonRows(first!.buttons!, first!.columns))).toEqual([
      "Цены",
      "О нас",
      "Я в клубе",
    ]);
    const [again] = await chat.press("Я в клубе");
    expect(shape(buttonRows(again!.buttons!))).toEqual(["Цены", "КлубнаяО нас", "Я в клубе"]);
  });
});

describe("что умеет кнопка", () => {
  it("копирует, делится ботом, открывает страницу внутри Telegram", async () => {
    const spec = bot({
      buttons: [
        { text: ru("Цены"), go: "price" },
        { text: ru("О нас"), go: "about" },
        { text: ru("Код"), copy: ru("SALE для {user.name}"), style: "success" },
        { text: ru("Позвать"), share: ru("Мой клуб"), icon: "5368324170671202286" },
        { text: ru("Карта"), app: "https://example.com/map" },
      ],
    });
    expect(codes(spec)).toEqual([]);
    const [m] = await simChat(spec, { userName: "Аня" }).command("start");
    expect(m!.buttons!.slice(2)).toEqual([
      { text: "Код", copy: "SALE для Аня", style: "success" },
      {
        text: "Позвать",
        url: "https://t.me/share/url?url=https%3A%2F%2Ft.me%2Fsim_bot&text=%D0%9C%D0%BE%D0%B9+%D0%BA%D0%BB%D1%83%D0%B1",
        icon: "5368324170671202286",
      },
      { text: "Карта", app: "https://example.com/map" },
    ]);
  });

  it("запоминает ответ: его видно в текстах словами и в развилке кодом", async () => {
    const spec = bot(
      {
        buttons: [
          { text: ru("Йога"), go: "sum", set: { as: "topic", value: "yoga" } },
          { text: ru("Бокс"), go: "sum", set: { as: "topic", value: "box" } },
          { text: ru("Цены"), go: "price" },
          { text: ru("О нас"), go: "about" },
        ],
      },
      {
        steps: {
          sum: {
            type: "branch",
            if: { var: "topic", op: "eq", value: "box" },
            then: "yes",
            else: "no",
          },
          yes: { type: "message", text: ru("Бокс: {topic}"), next: "hello" },
          no: { type: "message", text: ru("Другое: {topic}"), next: "hello" },
        },
      },
    );
    expect(codes(spec)).toEqual([]);
    const chat = simChat(spec);
    await chat.command("start");
    expect(texts(await chat.press("Бокс"))[0]).toBe("Бокс: Бокс");
    expect(texts(await chat.press("Йога"))[0]).toBe("Другое: Йога");
    // Чужой код из старого сообщения ничего не меняет.
    expect(await chat.pressData("s:hello:gone")).toEqual([]);
  });

  it("«Назад» возвращает туда, откуда пришли, и не ходит по кругу", async () => {
    const chat = simChat(bot());
    await chat.command("start");
    await chat.press("Цены");
    await chat.press("Подробнее");
    expect(texts(await chat.press("Назад"))).toEqual(["Цены: 100"]);
    expect(texts(await chat.press("Назад"))).toEqual(["Привет"]);
    // Старая кнопка, когда путь уже начат заново: в меню, а не в тишину.
    expect(texts(await chat.pressData("back:more"))).toEqual(["Привет"]);
  });

  it("проверка схемы: одно действие, верные ссылки, понятные ошибки", () => {
    const one = (b: object) =>
      codes(
        bot({
          buttons: [
            { text: ru("Цены"), go: "price" },
            { text: ru("О нас"), go: "about" },
            { text: ru("X"), ...b },
          ],
        }),
      );
    expect(one({})).toEqual(["button_without_target"]);
    expect(one({ go: "price", back: true })).toEqual(["button_two_actions"]);
    expect(one({ back: true, set: { as: "x", value: "y" } })).toEqual(["button_two_actions"]);
    expect(one({ copy: ru("{nobody}") })).toEqual(["unknown_variable"]);
    expect(one({ copy: ru(" ") })).toEqual(["empty_text"]);
    expect(one({ go: "price", when: { var: "nobody", op: "set" } })).toEqual(["unknown_variable"]);
    expect(one({ app: "http://example.com" })).toEqual(["schema"]);
    const twins = bot({
      buttons: [
        { text: ru("Цены"), go: "price", set: { as: "x", value: "a" } },
        { text: ru("О нас"), go: "about", set: { as: "x", value: "a" } },
      ],
    });
    expect(codes(twins)).toEqual(["button_values"]);
    const long = checkSpec(
      bot({
        buttons: [
          { text: ru("Цены"), go: "price" },
          { text: ru("О нас"), go: "about" },
          { text: ru("X"), copy: ru("я".repeat(257)) },
        ],
      }),
    );
    expect(long).toMatchObject({ ok: false, issues: [{ code: "text_too_long" }] });
  });
});

describe("открывать на месте прошлого сообщения", () => {
  const spec = bot();
  (spec.steps.price as Msg).replace = true;
  (spec.steps.more as Msg).replace = true;

  it("нажатие правит нажатое сообщение, а команда и текст шлют новое", async () => {
    const chat = simChat(spec);
    const [first] = await chat.command("start");
    const [second] = await chat.press("Цены");
    expect(second).toMatchObject({ text: "Цены: 100", edit: { id: chat.outbox.idOf(first!) } });
    const [third] = await chat.press("Подробнее");
    expect(third).toMatchObject({ edit: second!.edit });
    // Меню без пометки приходит новым сообщением.
    expect((await chat.press("В начало"))[0]).not.toHaveProperty("edit");
    expect((await chat.event({ kind: "callback", data: "g:price" }))[0]).not.toHaveProperty("edit");
  });

  it("фото не превратить в текст: тогда новое сообщение", async () => {
    const photo = bot({ media: { kind: "photo", url: "https://example.com/a.jpg" } });
    (photo.steps.price as Msg).replace = true;
    const chat = simChat(photo);
    await chat.command("start");
    expect((await chat.press("Цены"))[0]).not.toHaveProperty("edit");
  });

  it("проба в телефоне меняет сообщение на том же месте", async () => {
    const phone = phoneSession(spec, { lang: "ru" });
    await phone.start();
    const before = phone.lines().length;
    const lines = await phone.press(phone.buttons()[0]!);
    expect(lines).toHaveLength(before);
    expect(lines.at(-1)).toMatchObject({ from: "bot", msg: { text: "Цены: 100" } });
    expect(phone.buttons().map((b) => b.text)).toEqual(["Подробнее", "Назад"]);
  });
});

describe("постоянное меню под полем ввода", () => {
  const menu: BotSpec["menu"] = {
    text: ru("Меню внизу"),
    hint: ru("Выберите раздел"),
    buttons: [
      { text: ru("Прайс"), go: "price" },
      { text: ru("О клубе"), go: "about", join: true },
      { text: ru("Имя"), go: "ask" },
    ],
  };
  const steps: BotSpec["steps"] = {
    ask: { type: "ask", text: ru("Как вас зовут?"), input: "text", saveAs: "name", next: "tel" },
    tel: { type: "ask", text: ru("Телефон?"), input: "phone", saveAs: "phone", next: "bye" },
    bye: { type: "message", text: ru("Спасибо, {name}"), next: "hello" },
  };
  const spec = bot({}, { menu, steps });
  const rows = [["Прайс", "О клубе"], ["Имя"]];

  it("приходит с /start один раз и не мешает кнопкам под сообщением", async () => {
    expect(codes(spec)).toEqual([]);
    const chat = simChat(spec);
    expect(await chat.command("start")).toMatchObject([
      { text: "Меню внизу", menu: { rows, hint: "Выберите раздел" } },
      { text: "Привет" },
    ]);
    const out = await chat.press("О нас");
    expect(texts(out)).toEqual(["Мы клуб", "Привет"]);
    expect(out.some((m) => m.menu)).toBe(false);
    // /start снова: клиент мог очистить переписку вместе с меню.
    expect((await chat.command("start"))[0]).toMatchObject({ menu: { rows } });
  });

  it("меню садится на обычное сообщение, если оно есть: лишнего не шлём", async () => {
    const plain = bot({}, { menu, start: "about", steps });
    expect(await simChat(plain).command("start")).toMatchObject([
      { text: "Мы клуб", menu: { rows } },
      { text: "Привет" },
    ]);
  });

  it("нажатие важнее вопроса, а просьба номера возвращает меню на место", async () => {
    const chat = simChat(spec);
    await chat.command("start");
    expect(texts(await chat.send("Имя"))).toEqual(["Как вас зовут?"]);
    expect(texts(await chat.send("Прайс"))).toEqual(["Цены: 100"]);
    await chat.send("Имя");
    expect((await chat.send("Аня"))[0]).toHaveProperty("request");
    const out = await chat.event({ kind: "contact", phone: "+77010000000", own: true });
    expect(out[0]).toMatchObject({ text: "Спасибо, Аня", menu: { rows } });
    expect(out[0]).not.toHaveProperty("removeKeyboard");
  });

  it("пока клиент пишет человеку, меню возвращает его к боту", async () => {
    const chat = simChat(bot({}, { menu, steps }));
    await chat.command("start");
    await chat.event({ kind: "seller_reply" });
    expect(texts(await chat.send("Прайс"))).toEqual(["Цены: 100"]);
    expect((await chat.store.getConversation("1001"))!.mode).toBe("bot");
  });

  it("меню убрали из бота: клавиатура уходит со следующим обычным сообщением", async () => {
    const chat = simChat(spec);
    await chat.command("start");
    const without = simChat(bot({}, { steps: { hello: bot().steps.hello! } }), {
      store: chat.store,
    });
    const out = await without.pressData("g:about");
    expect(out[0]).toMatchObject({ text: "Мы клуб", removeKeyboard: true });
    expect((await without.pressData("g:about"))[0]).not.toHaveProperty("removeKeyboard");
  });

  it("шаг, до которого ведёт только меню, достижим; одинаковые подписи и пустые запрещены", () => {
    expect(codes(spec)).toEqual([]);
    const { menu: _, ...none } = spec;
    expect(codes(none as BotSpec)).toEqual([
      "unreachable_step",
      "unreachable_step",
      "unreachable_step",
    ]);
    const bad = (buttons: NonNullable<BotSpec["menu"]>["buttons"]) =>
      codes({ ...spec, menu: { ...menu!, buttons: [...menu!.buttons, ...buttons] } });
    expect(bad([{ text: ru("Прайс"), go: "about" }])).toEqual(["menu_duplicate"]);
    expect(bad([{ text: ru(""), go: "about" }])).toEqual(["empty_text"]);
    expect(bad([{ text: ru("Куда"), go: "nowhere" }])).toEqual(["unknown_step"]);
  });

  it("проба в телефоне показывает меню и нажимает его", async () => {
    const phone = phoneSession(spec, { lang: "ru" });
    expect(phone.menu()).toBeNull();
    await phone.start();
    expect(phone.menu()).toEqual({ rows, hint: "Выберите раздел" });
    const lines = await phone.say("Прайс");
    expect(lines.at(-1)).toMatchObject({ msg: { text: "Цены: 100" } });
  });
});
