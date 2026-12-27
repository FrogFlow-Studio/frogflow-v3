/**
 * Счёт для шага «Посчитать»: числа, + - * /, скобки и ответы клиента в {фигурных скобках}.
 * Свой разбор вместо eval: формулу пишет владелец, исполняться как код она не должна.
 */
type Values = Record<string, unknown>;

const TOKEN = /\s*(?:(\d+(?:[.,]\d+)?)|\{([a-z][a-z0-9_]*)(?:\.([a-z][a-z0-9_]*))?\}|([-+*/()]))/y;
/** Глубже скобок никто не пишет, а длинная строка скобок не должна ронять бота. */
const MAX_DEPTH = 20;

/** Ответ клиента числом: «1 500», «12,5». Не число — ноль. */
function toNumber(v: unknown): number {
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = typeof v === "string" ? Number(v.replace(/[\s\u00a0]/g, "").replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
}

function valueOf(vars: Values, name: string, field?: string): number {
  const v = vars[name];
  if (!field) return toNumber(v);
  return typeof v === "object" && v !== null ? toNumber((v as Values)[field]) : 0;
}

/** Итог формулы. null — в формуле ошибка; деление на ноль даёт ноль. */
export function runFormula(expr: string, vars: Values): number | null {
  const tokens: Array<number | string> = [];
  TOKEN.lastIndex = 0;
  const src = expr.trimEnd();
  while (TOKEN.lastIndex < src.length) {
    const m = TOKEN.exec(src);
    if (!m) return null;
    if (m[1]) tokens.push(Number(m[1].replace(",", ".")));
    else if (m[2]) tokens.push(valueOf(vars, m[2], m[3]));
    else tokens.push(m[4]!);
  }
  let at = 0;
  let bad = false;
  function atom(depth: number): number {
    const t = tokens[at++];
    if (typeof t === "number") return t;
    if (depth > MAX_DEPTH) bad = true;
    else if (t === "-") return -atom(depth + 1);
    else if (t === "(") {
      const v = sum(depth + 1);
      if (tokens[at++] === ")") return v;
    }
    bad = true;
    return 0;
  }
  function product(depth: number): number {
    let v = atom(depth);
    while (!bad && (tokens[at] === "*" || tokens[at] === "/")) {
      const times = tokens[at++] === "*";
      const by = atom(depth);
      v = times ? v * by : by === 0 ? 0 : v / by;
    }
    return v;
  }
  function sum(depth: number): number {
    let v = product(depth);
    while (!bad && (tokens[at] === "+" || tokens[at] === "-")) {
      const plus = tokens[at++] === "+";
      const by = product(depth);
      v = plus ? v + by : v - by;
    }
    return v;
  }
  const v = sum(0);
  if (bad || at !== tokens.length) return null;
  // 0,1 + 0,2 клиент должен увидеть как 0,3.
  return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : 0;
}
