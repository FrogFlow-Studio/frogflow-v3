import { builtinBlocks } from "./engine/blocks/index";
import { validateSpec, type BotSpec, type Issue } from "./spec";
import { endlessLoops } from "./spec/loop";
import { BLOCK_PARAMS, type BlockName } from "./spec/block-params";

/** Предел Telegram: длиннее сообщение не уйдёт, и клиент останется без ответа. */
const TEXT_MAX = 4096;
/** Сколько знаков копирует кнопка «Скопировать». */
const COPY_MAX = 256;

/**
 * Описание годится для работы: верно само по себе, все его блоки есть в движке и настроены
 * без ошибок, а счёт pay.invoice умеет доставить канал (сейчас это только Звёзды Telegram).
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

function blockIssues(
  spec: BotSpec,
  path: string,
  step: { block: string; params?: Record<string, unknown> | undefined },
): Issue[] {
  if (!Object.hasOwn(builtinBlocks, step.block) || !Object.hasOwn(BLOCK_PARAMS, step.block))
    return [{ code: "unknown_block", path, message: `Нет блока «${step.block}»` }];
  const p = step.params ?? {};
  if (step.block === "pay.invoice" && String(p.currency).toUpperCase() !== "XTR")
    return [
      {
        code: "unsupported_payment",
        path,
        message: "Счёт в Telegram пока только в Звёздах, для тенге есть перевод pay.transfer",
      },
    ];
  const parsed = BLOCK_PARAMS[step.block as BlockName].safeParse(p);
  if (!parsed.success)
    return parsed.error.issues.map((i) => ({
      code: "block_params" as const,
      path: `${path}.params${i.path.length ? `.${i.path.join(".")}` : ""}`,
      message: i.message,
    }));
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
