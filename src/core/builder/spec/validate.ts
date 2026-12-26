import { BotSpec, type LocalText, type Step } from "./schema";

export type IssueCode =
  | "schema"
  | "unknown_step"
  | "unknown_table"
  | "unknown_field"
  | "unreachable_step"
  | "dead_end"
  | "missing_translation"
  | "empty_text"
  | "default_language_not_listed"
  | "button_without_target"
  | "choices_required"
  | "unknown_variable"
  | "poll_limits"
  | "media_and_album"
  | "payments_required"
  | "transfer_details_required"
  | "unknown_block"
  | "unsupported_payment"
  | "block_params"
  | "text_too_long";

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
export function stepTargets(step: Step): string[] {
  switch (step.type) {
    case "message":
      return [
        ...(step.next ? [step.next] : []),
        ...(step.buttons ?? []).flatMap((b) => (b.go ? [b.go] : [])),
      ];
    case "ask":
    case "poll":
    case "save":
    case "notify_owner":
      return [step.next];
    case "pick":
      return [step.next, ...(step.empty ? [step.empty] : [])];
    case "branch":
      return [step.then, step.else];
    case "block":
      return [
        ...(step.next ? [step.next] : []),
        ...(step.onFail ? [step.onFail] : []),
        // Шаг, который блок запустит позже сам (конец подписки у access.invite).
        ...(typeof step.params?.onExpire === "string" ? [step.params.onExpire] : []),
        ...(typeof step.params?.onPaid === "string" ? [step.params.onPaid] : []),
      ];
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
    step.buttons?.forEach((b, i) => out.push([`buttons.${i}.text`, b.text]));
  if (step.type === "ask") step.choices?.forEach((c, i) => out.push([`choices.${i}.text`, c.text]));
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
  "access.invite": "access",
  "ticket.issue": "ticket",
  "seats.pick": "seats",
  "invite.link": "invite",
};

/** Переменные, которые шаг кладёт в разговор. */
function produces(step: Step): string[] {
  if (step.type === "ask" || step.type === "poll" || step.type === "pick") return [step.saveAs];
  if (step.type === "block") {
    const saveAs = step.params?.saveAs;
    if (typeof saveAs === "string") return [saveAs];
    const def = BLOCK_OUTPUT[step.block];
    return def ? [def] : [];
  }
  return [];
}

const VAR_RE = /\{([a-z][a-z0-9_]*)(?:\.[a-z][a-z0-9_]*)?\}/g;

/** Встроенные переменные, доступные в любом шаге. */
export const BUILTIN_VARS: ReadonlySet<string> = new Set([
  "user",
  "bot",
  "order",
  "payment",
  "booking",
]);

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

  if (!stepIds.has(spec.start)) add("unknown_step", "start", `Нет шага «${spec.start}»`);
  for (const [cmd, target] of Object.entries(spec.commands ?? {}))
    if (!stepIds.has(target)) add("unknown_step", `commands.${cmd}`, `Нет шага «${target}»`);
  if (spec.payments && !stepIds.has(spec.payments.onPaid))
    add("unknown_step", "payments.onPaid", `Нет шага «${spec.payments.onPaid}»`);

  // Переменные, которые где-либо задаются; используются для мягкой проверки шаблонов.
  const knownVars = new Set<string>(BUILTIN_VARS);
  for (const step of Object.values(spec.steps)) produces(step).forEach((v) => knownVars.add(v));

  for (const [id, step] of Object.entries(spec.steps)) {
    const at = `steps.${id}`;
    for (const target of stepTargets(step))
      if (!stepIds.has(target)) add("unknown_step", at, `Переход в несуществующий шаг «${target}»`);

    if (!TERMINAL.has(step.type) && stepTargets(step).length === 0)
      add("dead_end", at, "У шага нет продолжения: добавьте next, кнопку или сделайте его концом");

    if (step.type === "message")
      step.buttons?.forEach((b, i) => {
        if (!b.go && !b.url)
          add("button_without_target", `${at}.buttons.${i}`, "Кнопка никуда не ведёт");
      });

    if (step.type === "ask" && step.input === "choice" && !step.choices?.length)
      add("choices_required", at, "Для выбора нужны варианты ответа");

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

    if (step.type === "block" && step.block.startsWith("pay.")) {
      if (!spec.payments)
        add("payments_required", at, "Есть приём оплаты, но не указано, что делать после неё");
      if (step.block === "pay.transfer" && !step.params?.to)
        add("transfer_details_required", at, "Не указано, куда переводить деньги");
    }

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

    for (const [path, text] of texts(step)) {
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

  for (const [tableId, table] of Object.entries(spec.tables))
    for (const [fieldId, field] of Object.entries(table.fields))
      if (field.type === "ref" && (!field.ref || !spec.tables[field.ref]))
        add(
          "unknown_table",
          `tables.${tableId}.fields.${fieldId}`,
          "Ссылка на несуществующую таблицу",
        );

  // Достижимость: от start, от команд и от шага после оплаты.
  const reachable = new Set<string>();
  const queue = [
    spec.start,
    ...Object.values(spec.commands ?? {}),
    ...(spec.payments ? [spec.payments.onPaid] : []),
  ].filter((s) => stepIds.has(s));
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
