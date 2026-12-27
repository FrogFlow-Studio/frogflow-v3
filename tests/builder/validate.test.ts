import { describe, expect, it } from "vitest";
import { validateSpec, type BotSpec, type Issue } from "@/core/builder/spec";
import { salonSpec } from "./salon";

const codes = (issues: Issue[]) => issues.map((i) => `${i.code}@${i.path}`);

function check(mutate: (s: BotSpec) => void) {
  const spec = salonSpec();
  mutate(spec);
  const r = validateSpec(spec);
  if (r.ok) throw new Error("ожидались ошибки");
  return codes(r.issues);
}

describe("validateSpec", () => {
  it("принимает правильного бота записи", () => {
    const r = validateSpec(salonSpec());
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("отклоняет то, что не похоже на спецификацию", () => {
    const r = validateSpec({ hello: "world" });
    expect(r.ok).toBe(false);
    expect(r.issues.every((i) => i.code === "schema")).toBe(true);
  });

  it("поиску строки нужен столбец с ответом или «его собственные»", () => {
    const find = (params: Record<string, unknown>) => (s: BotSpec) => {
      s.steps.find = {
        type: "block",
        block: "table.find",
        params: { table: Object.keys(s.tables)[0]!, saveAs: "row", ...params },
        next: s.start,
      } as BotSpec["steps"][string];
    };
    const col = Object.keys(Object.values(salonSpec().tables)[0]!.fields)[0]!;
    expect(check(find({ by: col }))).toContain("block_params@steps.find");
    expect(check(find({}))).toContain("block_params@steps.find");
    const whole = salonSpec();
    find({ mine: true })(whole);
    expect(validateSpec(whole).issues.map((i) => i.code)).not.toContain("block_params");
  });

  it("ловит переход в несуществующий шаг", () => {
    expect(
      check((s) => {
        (s.steps.ask_name as { next: string }).next = "nowhere";
      }),
    ).toContain("unknown_step@steps.ask_name");
  });

  it("ловит несуществующий старт и команду", () => {
    const issues = check((s) => {
      s.start = "missing";
      s.commands = { help: "missing_too" };
    });
    expect(issues).toContain("unknown_step@start");
    expect(issues).toContain("unknown_step@commands.help");
  });

  it("ловит тупик: сообщение без продолжения", () => {
    expect(
      check((s) => {
        s.steps.hello = { type: "message", text: { ru: "Привет", kk: "Сәлем" } };
      }),
    ).toContain("dead_end@steps.hello");
  });

  it("ловит кнопку в никуда", () => {
    expect(
      check((s) => {
        s.steps.hello = {
          type: "message",
          text: { ru: "Привет", kk: "Сәлем" },
          buttons: [{ text: { ru: "Да", kk: "Иә" } }],
          next: "choose_service",
        };
      }),
    ).toContain("button_without_target@steps.hello.buttons.0");
  });

  it("ловит недостижимый шаг", () => {
    expect(
      check((s) => {
        s.steps.orphan = { type: "end", text: { ru: "!", kk: "!" } };
      }),
    ).toContain("unreachable_step@steps.orphan");
  });

  it("ловит пропущенный перевод и пустой текст", () => {
    const issues = check((s) => {
      s.steps.ask_name = {
        ...s.steps.ask_name,
        text: { ru: "Как вас зовут?" },
      } as BotSpec["steps"][string];
      s.steps.done = { type: "end", text: { ru: "  ", kk: "Рахмет" } };
    });
    expect(issues).toContain("missing_translation@steps.ask_name.text");
    expect(issues).toContain("empty_text@steps.done.text.ru");
  });

  it("ловит неизвестную таблицу и поле", () => {
    const issues = check((s) => {
      (s.steps.choose_service as { from: string }).from = "nope";
      (s.steps.save_request as { values: Record<string, string> }).values.extra = "{name}";
    });
    expect(issues).toContain("unknown_table@steps.choose_service");
    expect(issues).toContain("unknown_field@steps.save_request");
  });

  it("ловит переменную, которая нигде не задаётся", () => {
    expect(
      check((s) => {
        s.steps.done = {
          type: "end",
          text: { ru: "Спасибо, {nickname}", kk: "Рахмет, {nickname}" },
        };
      }),
    ).toContain("unknown_variable@steps.done.text.ru");
  });

  it("ловит выбор без вариантов и язык по умолчанию вне списка", () => {
    const issues = check((s) => {
      s.bot.defaultLanguage = "en";
      s.steps.ask_name = {
        type: "ask",
        text: { ru: "?", kk: "?" },
        input: "choice",
        saveAs: "name",
        next: "ask_phone",
      };
    });
    expect(issues).toContain("default_language_not_listed@bot.defaultLanguage");
    expect(issues).toContain("choices_required@steps.ask_name");
  });

  it("ловит ссылочное поле на несуществующую таблицу", () => {
    expect(
      check((s) => {
        s.tables.requests!.fields.master = {
          type: "ref",
          label: { ru: "Мастер", kk: "Шебер" },
          ref: "masters",
        };
      }),
    ).toContain("unknown_table@tables.requests.fields.master");
  });
});
