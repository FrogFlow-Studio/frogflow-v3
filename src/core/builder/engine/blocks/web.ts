import { SYSTEM } from "../i18n";
import type { Block, Row, ServiceCall, Value } from "../types";

/**
 * web.send — отправить данные клиента в чужой сервис: CRM, Google Таблицу, Make, свой сайт.
 * Сам запрос делает движок после сохранения разговора, поэтому данные уходят один раз. С wait
 * клиент ждёт ответа, и поля ответа видны как {answer.…}; без него разговор идёт дальше сразу.
 */

/** Номер отправки, ответа на которую ждёт клиент. */
export const SENT = "_sent";
/** Сколько ждём ответа, прежде чем считать отправку пропавшей. Сам запрос обрывается раньше. */
export const SERVICE_WAIT_MS = 2 * 60_000;
/** Столько ответов подряд бот обработает без клиента: два шага не могут звать друг друга вечно. */
const HOPS = 8;

const KEYS_MAX = 40;
const VALUE_MAX = 300;
const DEPTH = 3;

export const saveAsOf = (params: Record<string, unknown> | undefined): string =>
  typeof params?.saveAs === "string" ? params.saveAs : "answer";

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url.slice(0, 60);
  }
}

export const dataLines = (call: ServiceCall): string =>
  Object.entries(call.data)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n")
    .slice(0, 1500);

/** Имя поля ответа, каким его пишут в тексте: {answer.order_id}. */
export const answerKey = (raw: string): string =>
  raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

/** Ответ сервиса — строка простых значений. Вложенное раскладывается: order.id станет order_id. */
export function answerRow(body: string): Row {
  const row: Row = {};
  const put = (key: string, v: Value) => {
    if (!key || Object.hasOwn(row, key) || Object.keys(row).length >= KEYS_MAX) return;
    row[key] = typeof v === "string" ? v.slice(0, VALUE_MAX) : v;
  };
  const walk = (v: unknown, path: string, depth: number) => {
    if (typeof v !== "object" || v === null) {
      if (["string", "number", "boolean"].includes(typeof v)) put(path, v as Value);
      return;
    }
    if (depth >= DEPTH) return;
    for (const [k, x] of Object.entries(v).slice(0, KEYS_MAX)) {
      const key = answerKey(k);
      if (key) walk(x, path ? answerKey(`${path}_${key}`) : key, depth + 1);
    }
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = body.trim();
  }
  if (typeof parsed === "object") walk(parsed, "", 0);
  put("text", typeof parsed === "object" ? body.trim() : String(parsed));
  return row;
}

type FieldOut = { name: string; value: string };

export const webSend: Block = {
  async run(ctx, input) {
    const { conv, effects, params } = ctx;
    if (input) {
      effects.messages.push({ chatId: conv.chatId, text: ctx.t(SYSTEM.oneMoment) });
      return "wait";
    }
    if (typeof params.url !== "string" || ctx.hop >= HOPS) return "fail";
    // Версия разговора у каждой записи своя: повтор события даст тот же номер и не сохранится.
    const id = `${conv.chatId}-${conv.rev + 1}-${effects.calls.length}`;
    const wait = params.wait === true;
    effects.calls.push({
      id,
      chatId: conv.chatId,
      step: ctx.step,
      url: params.url,
      data: Object.fromEntries(
        ((params.fields as FieldOut[] | undefined) ?? []).map((f) => [
          f.name,
          ctx.stored(f.value).slice(0, 2000),
        ]),
      ),
      wait,
    });
    if (!wait) return "next";
    conv.vars[SENT] = id;
    return "wait";
  },
};
