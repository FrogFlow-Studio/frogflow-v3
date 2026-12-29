import { isUserError, UserError } from "@/core/i18n/user-error";
import { reportError, type ErrorContext } from "./errors";
import { isShownError, SHOWN_ERROR, shownError } from "./shown-error";

/**
 * Ошибки серверных функций админки и панели оператора — в учёт ошибок.
 * Серверная функция бросает и сбои (база, Zernio, опечатка в коде), и
 * обычные отказы человеку («неверный пароль», «заказ уже закрыт»). Вторые —
 * не ошибки платформы, в Sentry их не шлём:
 *   • UserError ядра и ошибка разбора ввода (ZodError);
 *   • нет сессии (Unauthorized), redirect/notFound маршрутизатора;
 *   • обычный Error с русским текстом — так панели пишут отказы человеку.
 * Всё остальное (TypeError, «Zernio API 500», «duplicate key…») — сбой.
 */
/** Технические признаки сбоя, которые должны идти в Sentry даже при русском префиксе в Error. */
const TECHNICAL_FAILURE =
  /\b(timeout|timed out|econn|etimedout|enotfound|postgrest|postgres|supabase|sqlstate|duplicate key|violates|relation .* does not exist|syntax error|status\s*5\d\d|http\s*5\d\d|fetch failed|unexpected token|cannot read propert)\b/i;

export function isPlatformFailure(e: unknown): boolean {
  if (e === null || typeof e !== "object") return true;
  if (e instanceof Response) return false;
  const x = e as { name?: unknown; message?: unknown; isRedirect?: unknown; isNotFound?: unknown };
  if (x.isRedirect || x.isNotFound) return false;
  if (x.name === "UserError" || x.name === "ZodError" || x.name === SHOWN_ERROR) return false;
  const message = typeof x.message === "string" ? x.message : "";
  if (message === "Unauthorized") return false;
  if (TECHNICAL_FAILURE.test(message)) return true;
  if (e instanceof Error && e.constructor === Error && /[А-Яа-яЁё]/.test(message)) return false;
  return true;
}

/** Панель по файлу серверной функции: src/app/admin/… или src/app/operator/…. */
export function panelOf(filename: string | undefined): "admin" | "operator" | "app" {
  if (filename?.includes("/app/admin/")) return "admin";
  if (filename?.includes("/app/operator/")) return "operator";
  return "app";
}

type Call<R> = {
  next: () => Promise<R>;
  serverFnMeta?: { name?: string; filename?: string };
};

type Deps = {
  /** Клиент, если это админка и сессия продавца действует. */
  botId?: () => Promise<string | null>;
  report?: (e: unknown, c: ErrorContext) => Promise<void>;
};

/** Тело прослойки (src/start.ts): сбой — в учёт, ошибка идёт дальше как была. */
export async function reportServerFnFailure<R>(call: Call<R>, deps: Deps = {}): Promise<R> {
  try {
    return await call.next();
  } catch (e) {
    if (isPlatformFailure(e)) {
      try {
        const panel = panelOf(call.serverFnMeta?.filename);
        const botId = panel === "admin" && deps.botId ? await deps.botId() : null;
        await (deps.report ?? reportError)(e, {
          where: `serverFn:${panel}`,
          botId,
          extra: { fn: call.serverFnMeta?.name ?? "unknown" },
        });
      } catch {
        // Учёт ошибок не должен подменять исходную ошибку.
      }
    }
    throw e;
  }
}

export const SERVER_FAILED_TEXT =
  "Не удалось выполнить действие: сбой на сервере. Попробуйте ещё раз — мы уже получили отчёт.";
export const BAD_INPUT_TEXT =
  "Данные формы не прошли проверку. Проверьте поля и попробуйте ещё раз.";

/**
 * Что из серверной функции уходит в браузер (src/start.ts). Человеку — только
 * текст для него, помеченный ShownError (lib/shown-error):
 *   • UserError — переведённый на язык админки;
 *   • уже помеченный отказ (shownError — текст на языке магазина) — как есть;
 *   • русский отказ панели (`throw new Error("Пароли не совпадают")`) — как есть;
 *   • ошибка разбора ввода (ZodError) — «проверьте поля», без JSON схемы;
 *   • сбой — «сбой на сервере, попробуйте ещё раз» (в Sentry он ушёл раньше).
 * redirect/notFound, Response и конец сессии (Unauthorized) идут как были.
 */
export async function toScreenError(
  e: unknown,
  translate: (e: UserError) => Promise<string>,
): Promise<unknown> {
  if (isShownError(e)) return e;
  if (isUserError(e)) return shownError(await translate(e));
  if (isPlatformFailure(e))
    return shownError(await translate(new UserError("err.server.failed", SERVER_FAILED_TEXT)));
  const x = e as { name?: unknown; message?: unknown };
  if (x.name === "ZodError")
    return shownError(await translate(new UserError("err.server.badInput", BAD_INPUT_TEXT)));
  if (e instanceof Error && e.constructor === Error) return shownError(e.message);
  return e;
}
