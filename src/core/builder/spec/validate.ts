import { entryLinks, entrySteps } from "./entries";
import { runFormula } from "./formula";
import {
  BotSpec,
  type Button,
  type Condition,
  type Field,
  type LocalText,
  type Step,
  type Table,
} from "./schema";

export type IssueCode =
  | "schema"
  | "too_big"
  | "unknown_step"
  | "unknown_table"
  | "unknown_field"
  | "unreachable_step"
  | "dead_end"
  | "missing_translation"
  | "empty_text"
  | "default_language_not_listed"
  | "button_without_target"
  | "button_two_actions"
  | "button_values"
  | "menu_duplicate"
  | "choices_required"
  | "check_range"
  | "review_empty"
  | "form_empty"
  | "unknown_variable"
  | "poll_limits"
  | "media_and_album"
  | "place_name"
  | "cards_source"
  | "cards_choose"
  | "payments_required"
  | "transfer_details_required"
  | "unknown_block"
  | "unsupported_payment"
  | "block_params"
  | "text_too_long"
  | "unknown_tag"
  | "unknown_counter"
  | "bad_formula"
  | "bad_column"
  | "link_reserved"
  | "event_twice"
  | "endless_loop"
  | "ai_private"
  | "ai_empty"
  | "ai_human";

export interface Issue {
  code: IssueCode;
  path: string;
  message: string;
}

export type ValidationResult =
  { ok: true; spec: BotSpec; issues: [] } | { ok: false; issues: Issue[] };

/** Шаги, у которых нет продолжения по смыслу, и это нормально. */
const TERMINAL: ReadonlySet<Step["type"]> = new Set(["end", "handoff"]);

/** Переходы из шага в другие шаги. */
export const stepTargets = (step: Step): string[] => [
  ...ways(step),
  ...("nudge" in step && step.nudge ? [step.nudge.run] : []),
];

function ways(step: Step): string[] {
  switch (step.type) {
    case "message":
      return [
        ...(step.next ? [step.next] : []),
        ...(step.buttons ?? []).flatMap((b) => (b.go ? [b.go] : [])),
      ];
    case "ask":
    case "review":
    case "form":
    case "poll":
    case "save":
    case "notify_owner":
      return [step.next];
    case "pick":
      return [step.next, ...(step.empty ? [step.empty] : [])];
    case "branch":
      return [step.then, step.else];
    case "choose":
      return [...step.cases.map((c) => c.go), step.else];
    case "random":
      return step.options.map((o) => o.go);
    case "tag":
    case "calc":
      return [step.next];
    case "call":
      return [step.run, step.next];
    case "block":
      return [
        ...(step.next ? [step.next] : []),
        ...(step.onFail ? [step.onFail] : []),
        // Шаг, который блок запустит позже сам (конец подписки у access.invite).
        ...(typeof step.params?.onExpire === "string" ? [step.params.onExpire] : []),
        ...(typeof step.params?.onPaid === "string" ? [step.params.onPaid] : []),
      ];
    case "place":
    case "contact":
      return step.next ? [step.next] : [];
    case "cards":
      return [step.next, step.empty].filter((x) => x !== undefined);
    case "schedule":
      return [step.next, step.run];
    case "unschedule":
      return [step.next];
    case "handoff":
    case "end":
      return [];
  }
}

function texts(step: Step): Array<[string, LocalText]> {
  const out: Array<[string, LocalText]> = [];
  if ("text" in step && step.text) out.push(["text", step.text]);
  if (step.type === "message")
    step.buttons?.forEach((b, i) => {
      out.push([`buttons.${i}.text`, b.text]);
      if (b.copy) out.push([`buttons.${i}.copy`, b.copy]);
      if (b.share) out.push([`buttons.${i}.share`, b.share]);
    });
  if (step.type === "message")
    step.album?.forEach((m, i) => {
      if (m.caption) out.push([`album.${i}.caption`, m.caption]);
    });
  if (step.type === "place") {
    if (step.title) out.push(["title", step.title]);
    if (step.address) out.push(["address", step.address]);
  }
  if (step.type === "cards") {
    step.items?.forEach((c, i) => out.push([`items.${i}.text`, c.text]));
    if (step.choose) out.push(["choose", step.choose]);
  }
  if (step.type === "ask") {
    step.choices?.forEach((c, i) => out.push([`choices.${i}.text`, c.text]));
    if (step.error) out.push(["error", step.error]);
  }
  if (step.type === "review" && step.ok) out.push(["ok", step.ok]);
  if (step.type === "form" && step.button) out.push(["button", step.button]);
  if (step.type === "poll") {
    step.options.forEach((o, i) => out.push([`options.${i}.text`, o.text]));
    if (step.explanation) out.push(["explanation", step.explanation]);
  }
  return out;
}

/** Пределы Telegram для опроса: длиннее он не примет, и клиент останется без вопроса. */
const POLL_LIMITS: Array<[RegExp, number]> = [
  [/^text$/, 300],
  [/^options\./, 100],
  [/^explanation$/, 200],
];

/** Переменная, которую готовый блок задаёт по умолчанию. */
const BLOCK_OUTPUT: Record<string, string> = {
  "booking.slots": "booking",
  "shop.cart": "order",
  "quiz.run": "quiz",
  "pay.invoice": "invoice",
  "pay.transfer": "invoice",
  "pay.terms": "bill",
  "access.invite": "access",
  "ticket.issue": "ticket",
  "gift.issue": "gift",
  "seats.pick": "seats",
  "invite.link": "invite",
};

/** Что делает кнопка. Старые описания держали go вместе с url: это по-прежнему можно. */
const actions = (b: Button) =>
  [b.go ?? b.url, b.back, b.app, b.copy, b.share].filter((x) => x !== undefined).length;

/** Переменные, которые шаг кладёт в разговор. */
function produces(step: Step): string[] {
  if (step.type === "message")
    return (step.buttons ?? []).flatMap((b) => (b.set ? [b.set.as] : []));
  if (step.type === "ask" || step.type === "poll" || step.type === "pick" || step.type === "cards")
    return [step.saveAs];
  if (step.type === "block") {
    const saveAs = step.params?.saveAs;
    // Без ожидания ответа запоминать нечего.
    if (step.block === "web.send" && step.params?.wait !== true) return [];
    if (typeof saveAs === "string") return [saveAs];
    if (step.block === "web.send") return ["answer"];
    const def = BLOCK_OUTPUT[step.block];
    return def ? [def] : [];
  }
  return [];
}

const TEMPLATE_VARS = /\{([a-z][a-z0-9_]*)(?:\.([a-z][a-z0-9_]*))?(?:\|[^{}]*)?\}/g;
/** Столбцы, которые есть у строки и без описания: их пишет сам бот. */
const known = (table: Table, field: string) =>
  Object.hasOwn(table.fields, field) || ["id", "client", "total", "items"].includes(field);

const VAR_RE = /\{([a-z][a-z0-9_]*)(?:\.[a-z][a-z0-9_]*)?(?:\|[^{}]*)?\}/g;

/** Встроенные переменные, доступные в любом шаге. */
export const BUILTIN_VARS: ReadonlySet<string> = new Set([
  "user",
  "now",
  "bot",
  "order",
  "payment",
  "booking",
  "tags",
  "calc",
  "buyer",
  "event",
  "join",
]);

/** Код ссылки «позвать друга»: r_<номер гостя>. */
export const FRIEND_LINK = /^r_\d{1,20}$/;

/**
 * Проверяет спецификацию: схему, ссылки между шагами и таблицами, достижимость, тупики,
 * переводы на все языки бота и использование переменных. Ничего не исправляет.
 */
export function validateSpec(input: unknown): ValidationResult {
  const parsed = BotSpec.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        code: "schema" as const,
        path: i.path.join("."),
        message: i.message,
      })),
    };
  }
  const spec = parsed.data;
  const issues: Issue[] = [];
  const add = (code: IssueCode, path: string, message: string) =>
    issues.push({ code, path, message });
  const stepIds = new Set(Object.keys(spec.steps));

  if (!spec.bot.languages.includes(spec.bot.defaultLanguage))
    add(
      "default_language_not_listed",
      "bot.defaultLanguage",
      "Язык по умолчанию не входит в языки бота",
    );

  for (const { path, go } of entryLinks(spec))
    if (!stepIds.has(go)) add("unknown_step", path, `Нет шага «${go}»`);

  // Переменные, которые где-либо задаются; используются для мягкой проверки шаблонов.
  const knownVars = new Set<string>(BUILTIN_VARS);
  const answers = new Set(Object.values(spec.steps).flatMap(produces));
  answers.forEach((v) => knownVars.add(v));

  const tag = (id: string, path: string) => {
    if (!Object.hasOwn(spec.tags ?? {}, id)) add("unknown_tag", path, `Нет метки «${id}»`);
  };
  const counter = (id: string, path: string) => {
    if (!Object.hasOwn(spec.counters ?? {}, id))
      add("unknown_counter", path, `Нет счётчика «${id}»`);
  };
  const condition = (c: Condition, path: string) => {
    if (!knownVars.has(c.var))
      add("unknown_variable", path, `Переменная {${c.var}} нигде не задаётся`);
    if (answers.has(c.var)) return;
    if (c.var === "tags") tag(c.field ?? "", path);
    if (c.var === "calc") counter(c.field ?? "", path);
  };

  for (const [code, link] of Object.entries(spec.links ?? {})) {
    if (link.tag) tag(link.tag, `links.${code}`);
    if (FRIEND_LINK.test(code))
      add("link_reserved", `links.${code}`, "Такие ссылки бот сам даёт гостям, чтобы звать друзей");
  }

  const codes = (spec.events ?? []).map((e) => e.code);
  codes.forEach((code, i) => {
    if (codes.indexOf(code) < i) add("event_twice", `events.${i}`, `Событие «${code}» уже есть`);
  });
  const { welcome, answers: groupAnswers } = spec.group ?? {};
  const inGroup: Array<[string, LocalText]> = [
    ...(welcome ? [["welcome", welcome] as [string, LocalText]] : []),
    ...(groupAnswers ?? []).map((a, i): [string, LocalText] => [`answers.${i}.text`, a.text]),
  ];
  for (const [path, text] of inGroup)
    for (const lang of spec.bot.languages) {
      const value = text[lang];
      if (value === undefined)
        add("missing_translation", `group.${path}`, `Нет текста на языке ${lang}`);
      else if (!value.trim()) add("empty_text", `group.${path}.${lang}`, "Пустой текст");
      else
        for (const m of value.matchAll(VAR_RE))
          if (m[1] !== "user")
            add("unknown_variable", `group.${path}.${lang}`, `В группе нет переменной {${m[1]}}`);
    }

  for (const [id, step] of Object.entries(spec.steps)) {
    const at = `steps.${id}`;
    for (const target of stepTargets(step))
      if (!stepIds.has(target)) add("unknown_step", at, `Переход в несуществующий шаг «${target}»`);

    const back = step.type === "message" && step.buttons?.some((b) => b.back);
    // Карточки без кнопки «Выбрать» только листают: дальше клиент идёт по меню.
    const gallery = step.type === "cards" && !step.choose;
    if (!TERMINAL.has(step.type) && stepTargets(step).length === 0 && !back && !gallery)
      add("dead_end", at, "У шага нет продолжения: добавьте next, кнопку или сделайте его концом");

    if (step.type === "message") {
      const values = new Set<string>();
      step.buttons?.forEach((b, i) => {
        const path = `${at}.buttons.${i}`;
        const n = actions(b);
        if (!n) add("button_without_target", path, "Кнопка никуда не ведёт");
        if (n > 1 || (n && b.set && !b.go))
          add("button_two_actions", path, "Действие у кнопки одно; запоминает только кнопка с go");
        if (b.set && values.has(b.set.value))
          add("button_values", path, `Код «${b.set.value}» уже у другой кнопки этого сообщения`);
        if (b.set) values.add(b.set.value);
        if (b.when) condition(b.when, `${path}.when`);
      });
    }

    if (step.type === "choose")
      step.cases.forEach((c, i) =>
        c.if.forEach((x, j) => condition(x, `${at}.cases.${i}.if.${j}`)),
      );
    if (step.type === "tag")
      [...(step.add ?? []), ...(step.remove ?? [])].forEach((x) => tag(x, at));
    if (step.type === "calc") {
      counter(step.set, at);
      if (runFormula(step.expr, {}) === null)
        add("bad_formula", `${at}.expr`, "Формула не читается: числа, ответы, + - * / и скобки");
      for (const m of step.expr.matchAll(VAR_RE))
        if (!knownVars.has(m[1]!))
          add("unknown_variable", `${at}.expr`, `Переменная {${m[1]}} нигде не задаётся`);
    }

    if (step.type === "ask" && /^(choice|many)$/.test(step.input) && !step.choices?.length)
      add("choices_required", at, "Для выбора нужны варианты ответа");

    if (step.type === "place" && !step.title !== !step.address)
      add("place_name", at, "Название места и адрес нужны вместе или не нужны совсем");

    if (step.type === "cards") {
      if (!step.items === !step.from)
        add("cards_source", at, "Карточки берутся из списка или из таблицы, что-то одно");
      if (step.from && !step.text) add("empty_text", `${at}.text`, "Нет текста карточки");
      if (step.next && !step.choose)
        add("cards_choose", at, "Дальше ведёт кнопка под карточкой: напишите её подпись");
      const codes = step.items?.map((c) => c.value) ?? [];
      if (new Set(codes).size < codes.length)
        add("button_values", at, "Коды карточек должны различаться");
      const table = step.from ? spec.tables[step.from] : undefined;
      if (step.from && !table) add("unknown_table", at, `Нет таблицы «${step.from}»`);
      if (table && step.photo && !table.fields[step.photo])
        add("unknown_field", at, `В таблице «${step.from}» нет поля «${step.photo}»`);
    }

    if (step.type === "message" && step.media && step.album)
      add("media_and_album", at, "Выберите что-то одно: файл или альбом");

    if (step.type === "poll") {
      if (step.correct !== undefined && step.correct >= step.options.length)
        add("poll_limits", `${at}.correct`, "Нет варианта с таким номером");
      for (const [path, text] of texts(step))
        for (const [lang, value] of Object.entries(text)) {
          const max = POLL_LIMITS.find(([re]) => re.test(path))![1];
          if (value.length > max)
            add("poll_limits", `${at}.${path}.${lang}`, `Telegram принимает до ${max} знаков`);
        }
    }

    if (step.type === "block" && step.block.startsWith("pay.") && step.block !== "pay.terms") {
      if (!spec.payments)
        add("payments_required", at, "Есть приём оплаты, но не указано, что делать после неё");
      if (step.block === "pay.transfer" && !step.params?.to)
        add("transfer_details_required", at, "Не указано, куда переводить деньги");
    }

    if (
      step.type === "block" &&
      step.block === "table.find" &&
      !step.params?.mine &&
      !(step.params?.by && step.params.value)
    )
      add("block_params", at, "Не указано, по какому столбцу и ответу искать строку");

    if (step.type === "notify_owner" && step.photo && !knownVars.has(step.photo))
      add("unknown_variable", `${at}.photo`, `Переменная {${step.photo}} нигде не задаётся`);

    if (step.type === "pick" || step.type === "save") {
      const tableId = step.type === "pick" ? step.from : step.table;
      const table = spec.tables[tableId];
      if (!table) add("unknown_table", at, `Нет таблицы «${tableId}»`);
      else {
        const fields = step.type === "pick" ? [step.label] : Object.keys(step.values);
        for (const f of fields)
          if (!table.fields[f]) add("unknown_field", at, `В таблице «${tableId}» нет поля «${f}»`);
      }
    }

    // Файл без слов — обычное сообщение. Кнопкам под альбомом нужна строка: их держит она.
    const wordless =
      step.type === "message" &&
      !!(step.media ?? (step.album && !step.buttons?.length)) &&
      Object.values(step.text).every((v) => !v?.trim());
    for (const [path, text] of texts(step)) {
      if (wordless && path === "text") continue;
      for (const lang of spec.bot.languages) {
        const value = text[lang];
        if (value === undefined)
          add("missing_translation", `${at}.${path}`, `Нет текста на языке ${lang}`);
        else if (value.trim() === "") add("empty_text", `${at}.${path}.${lang}`, "Пустой текст");
        else
          for (const m of value.matchAll(VAR_RE))
            if (!knownVars.has(m[1]!))
              add(
                "unknown_variable",
                `${at}.${path}.${lang}`,
                `Переменная {${m[1]}} нигде не задаётся`,
              );
      }
    }
    if (step.type === "schedule")
      for (const m of step.at.matchAll(VAR_RE))
        if (!knownVars.has(m[1]!))
          add("unknown_variable", `${at}.at`, `Переменная {${m[1]}} нигде не задаётся`);
    if (step.type === "save")
      for (const [field, tpl] of Object.entries(step.values))
        for (const m of tpl.matchAll(VAR_RE))
          if (!knownVars.has(m[1]!))
            add(
              "unknown_variable",
              `${at}.values.${field}`,
              `Переменная {${m[1]}} нигде не задаётся`,
            );
  }

  if (spec.menu) {
    const { text, hint, buttons } = spec.menu;
    const parts: Array<[string, LocalText]> = [
      ["text", text],
      ...(hint ? [["hint", hint] as [string, LocalText]] : []),
      ...buttons.map((b, i): [string, LocalText] => [`buttons.${i}.text`, b.text]),
    ];
    for (const lang of spec.bot.languages) {
      const labels = new Set<string>();
      for (const [path, t] of parts) {
        const value = t[lang]?.trim();
        if (value === undefined)
          add("missing_translation", `menu.${path}`, `Нет текста на языке ${lang}`);
        else if (!value) add("empty_text", `menu.${path}.${lang}`, "Пустой текст");
        else if (path.startsWith("buttons.")) {
          // Нажатие приходит текстом: по одинаковой подписи раздел не узнать.
          if (labels.has(value))
            add("menu_duplicate", `menu.${path}`, `«${value}» уже есть в меню`);
          labels.add(value);
        }
      }
    }
  }

  for (const [tableId, table] of Object.entries(spec.tables))
    for (const [fieldId, field] of Object.entries(table.fields))
      if (field.type === "ref" && (!field.ref || !spec.tables[field.ref]))
        add(
          "unknown_table",
          `tables.${tableId}.fields.${fieldId}`,
          "Ссылка на несуществующую таблицу",
        );
      else fieldIssues(table, field, `tables.${tableId}.fields.${fieldId}`);

  function fieldIssues(table: Table, field: Field, path: string) {
    if (["status", "list", "tag"].includes(field.type)) {
      const values = (field.options ?? []).map((o) => o.value);
      if (!values.length) add("bad_column", path, "У столбца нет ни одного варианта");
      if (new Set(values).size !== values.length)
        add("bad_column", path, "Варианты столбца повторяются");
      for (const o of field.options ?? [])
        for (const text of Object.values(o.say ?? {}))
          for (const m of text.matchAll(TEMPLATE_VARS))
            if (m[1] !== "user" && (m[1] !== "row" || (m[2] && !known(table, m[2]))))
              add("unknown_variable", path, `В сообщении о статусе нет {${m[1]}}`);
    }
    if (field.type === "calc") {
      const names = [...(field.expr ?? "").matchAll(TEMPLATE_VARS)].map((m) => m[1]!);
      if (!field.expr || runFormula(field.expr, {}) === null)
        add("bad_column", path, "Формула столбца не считается");
      for (const n of names)
        if (!Object.hasOwn(table.fields, n) || table.fields[n] === field)
          add("bad_column", path, `В формуле нет столбца {${n}}`);
    }
  }

  // Достижимость: от каждого входа в разговор.
  const reachable = new Set<string>();
  const queue = entrySteps(spec).filter((s) => stepIds.has(s));
  while (queue.length) {
    const id = queue.pop()!;
    if (reachable.has(id)) continue;
    reachable.add(id);
    for (const t of stepTargets(spec.steps[id]!))
      if (stepIds.has(t) && !reachable.has(t)) queue.push(t);
  }
  for (const id of stepIds)
    if (!reachable.has(id)) add("unreachable_step", `steps.${id}`, "До шага нельзя дойти");

  return issues.length ? { ok: false, issues } : { ok: true, spec, issues: [] };
}
