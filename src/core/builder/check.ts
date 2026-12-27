import { builtinBlocks } from "./engine/blocks/index";
import { stepTargets, validateSpec, type BotSpec, type Issue } from "./spec";
import { filledByBot } from "./build/edit";
import { countLimits, formSteps } from "./spec/answers";
import { endlessLoops } from "./spec/loop";
import { STARS_MONTHLY_MAX } from "./spec/acquirers";
import { BLOCK_PARAMS, type BlockName } from "./spec/block-params";

/** Предел Telegram: длиннее сообщение не уйдёт, и клиент останется без ответа. */
const TEXT_MAX = 4096;
/** Сколько знаков копирует кнопка «Скопировать». */
const COPY_MAX = 256;

/**
 * Описание годится для работы: верно само по себе, все его блоки есть в движке и настроены
 * без ошибок.
 */
export function checkSpec(
  input: unknown,
): { ok: true; spec: BotSpec } | { ok: false; issues: Issue[] } {
  const r = validateSpec(input);
  if (!r.ok) return r;
  const issues: Issue[] = [];
  for (const [id, step] of Object.entries(r.spec.steps)) {
    const path = `steps.${id}`;
    if ("text" in step && step.text)
      for (const [lang, value] of Object.entries(step.text))
        if (value.length > TEXT_MAX)
          issues.push({
            code: "text_too_long",
            path: `${path}.text.${lang}`,
            message: `Telegram принимает до ${TEXT_MAX} знаков`,
          });
    if (step.type === "message")
      step.buttons?.forEach((b, i) => {
        for (const [lang, value] of Object.entries(b.copy ?? {}))
          if (value.length > COPY_MAX)
            issues.push({
              code: "text_too_long",
              path: `${path}.buttons.${i}.copy.${lang}`,
              message: `Кнопка копирует до ${COPY_MAX} знаков`,
            });
      });
    if (step.type === "block") issues.push(...blockIssues(r.spec, path, step));
    if (step.type === "ask" && step.check) {
      const { min = -Infinity, max = Infinity } = step.check;
      const many = step.input === "many" || step.input === "photos" ? countLimits(step) : null;
      // У галочек без вариантов ошибка другая: сначала нужны сами варианты.
      const none = step.input === "many" && !step.choices?.length;
      if (min > max || (many && !none && many.min > many.max))
        issues.push({
          code: "check_range",
          path: `${path}.check`,
          message: "Под такие границы не подойдёт ни один ответ",
        });
    }
    if (step.type === "form" && !formSteps(r.spec, id).length)
      issues.push({ code: "form_empty", path, message: "После анкеты на странице нет вопросов" });
    if (step.type === "review" && !askedBefore(r.spec).has(id))
      issues.push({ code: "review_empty", path, message: "До итога бот ничего не спрашивает" });
  }
  // Здесь, а не в validateSpec: уже запущенный бот из-за новой проверки остановиться не должен.
  for (const ring of endlessLoops(r.spec))
    issues.push({
      code: "endless_loop",
      path: `steps.${ring[0]}`,
      message: `Бот ходит по кругу и не ждёт клиента: ${ring.join(", ")}`,
    });
  return issues.length ? { ok: false, issues } : { ok: true, spec: r.spec };
}

/** Шаги, до которых можно дойти от какого-нибудь вопроса. */
function askedBefore(spec: BotSpec): Set<string> {
  const queue = Object.values(spec.steps).flatMap((s) => (s.type === "ask" ? [s.next] : []));
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.pop()!;
    const step = Object.hasOwn(spec.steps, id) ? spec.steps[id] : undefined;
    if (!step || seen.has(id)) continue;
    seen.add(id);
    queue.push(...stepTargets(step));
  }
  // Вопросы общего куска: он вернётся к шагу после вызова.
  for (const s of Object.values(spec.steps)) if (s.type === "call") seen.add(s.next);
  return seen;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

function blockIssues(
  spec: BotSpec,
  path: string,
  step: Extract<BotSpec["steps"][string], { type: "block" }>,
): Issue[] {
  if (!Object.hasOwn(builtinBlocks, step.block) || !Object.hasOwn(BLOCK_PARAMS, step.block))
    return [{ code: "unknown_block", path, message: `Нет блока «${step.block}»` }];
  const p = step.params ?? {};
  // Подключена ли касса, видно только при запуске (paymentGap): здесь лишь то, чего не бывает.
  if (step.block === "pay.invoice" && p.monthly === true && p.currency !== "XTR")
    return [
      {
        code: "unsupported_payment",
        path,
        message: "Сама продлевается только подписка в Звёздах Telegram",
      },
    ];
  if (step.block === "pay.invoice" && p.monthly === true && Number(p.amount) > STARS_MONTHLY_MAX)
    return [
      {
        code: "unsupported_payment",
        path,
        message: `Подписка в Звёздах стоит не больше ${STARS_MONTHLY_MAX} в месяц`,
      },
    ];
  const parsed = BLOCK_PARAMS[step.block as BlockName].safeParse(p);
  if (!parsed.success)
    return parsed.error.issues.map((i) => ({
      code: "block_params" as const,
      path: `${path}.params${i.path.length ? `.${i.path.join(".")}` : ""}`,
      message: i.message,
    }));
  if (step.block === "ai.answer") {
    const tables = (p.tables ?? []) as string[];
    const byBot = filledByBot(spec);
    const issues: Issue[] = tables.flatMap((key): Issue[] => {
      if (!spec.tables[key])
        return [{ code: "unknown_table", path, message: `Нет таблицы «${key}»` }];
      // Там данные других клиентов: ИИ мог бы пересказать их чужому человеку.
      const message = `Таблицу «${key}» заполняют клиенты, показывать её ИИ нельзя`;
      return byBot.has(key) ? [{ code: "ai_private", path, message }] : [];
    });
    if (!str(p.facts).trim() && !tables.length)
      issues.push({ code: "ai_empty", path, message: "ИИ нечем отвечать: нет сведений" });
    if (!step.onFail)
      issues.push({ code: "ai_human", path, message: "Нет шага на случай, если ИИ не знает" });
    return issues;
  }
  if (step.block !== "shop.cart") return [];
  // Каталог без цен показал бы пустой список, а не ошибку.
  const table = typeof p.table === "string" ? p.table : "products";
  return ["name", "price"]
    .filter((f) => !spec.tables[table]?.fields[f])
    .map((f) => ({
      code: "unknown_field" as const,
      path,
      message: `Каталогу нужна таблица «${table}» с полем «${f}»`,
    }));
}
