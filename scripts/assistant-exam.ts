/**
 * Живой экзамен помощника магазина: 60 частых просьб (core/assistant/agent/exam-cases)
 * на настоящей модели. ТРАТИТ ДЕНЬГИ (около $0,05–0,08 за просьбу на Opus 5.5,
 * ~$3–5 за прогон) — запускать только по «да» Якова:
 *
 *   npx tsx scripts/assistant-exam.ts --spend --key-file <файл с ключом> [--model claude-opus-5-5] [--only 1-10]
 *
 * Ключ — из файла, не из окружения и не в командной строке (process.env читает
 * только src/config/env.ts; в истории оболочки ключу не место).
 *
 * В базу ничего не пишется: функции панели подменены записанными ответами
 * (EXAM_READS), записи отвечают { ok: true }. Оценка — какие функции модель
 * вызвала (need ⊆ вызванные) и где попросила «Да».
 */
import { readFileSync } from "node:fs";
import { ADMIN_CATALOG } from "../src/app/assistant/catalog.gen";
import { EXAM_CASES, EXAM_READS } from "../src/core/assistant/agent/exam-cases";
import { anthropicAgentModel, ASSISTANT_MODEL } from "../src/core/assistant/agent/model";
import { runAssistant } from "../src/core/assistant/agent/run";

const args = process.argv.slice(2);
const flag = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const keyFile = flag("--key-file");
const key = keyFile ? readFileSync(keyFile, "utf8").trim() : "";
if (!args.includes("--spend") || !key) {
  console.error(
    "Экзамен тратит деньги на модель. Нужны --key-file и флаг --spend (только по «да» Якова).",
  );
  process.exit(1);
}
const model = flag("--model") ?? ASSISTANT_MODEL;
const [from = 1, to = EXAM_CASES.length] = (flag("--only") ?? `1-${EXAM_CASES.length}`)
  .split("-")
  .map(Number);
const cases = EXAM_CASES.slice(from - 1, to);

let spent = 0;
let passed = 0;
for (const [n, c] of cases.entries()) {
  const called = new Set<string>();
  let yes: string | null = null;
  const r = await runAssistant(
    {
      scope: "admin",
      model: await anthropicAgentModel(key, model),
      text: c.ask,
      history: [],
      lang: "ru",
      about: "Магазин «Тест», валюта KZT, роль: владелец. Сейчас 19.12.2026 18:00 (Алматы).",
    },
    {
      catalog: ADMIN_CATALOG,
      invoke: async (e) => {
        called.add(e.name);
        return EXAM_READS[e.name] ?? (e.method === "GET" ? {} : { ok: true });
      },
      propose: async (e, _data, kind) => {
        called.add(e.name);
        yes = kind;
        return "exam";
      },
      pay: {
        hold: async () => "ok",
        settle: async (usd) => {
          spent += usd;
        },
        release: async () => {},
      },
      undo: {
        prepare: async () => null,
        list: async () => {
          called.add("list_undo");
          return [];
        },
        run: async () => ({ ok: false, reason: "exam" }),
      },
    },
  );
  const missing = c.need.filter((x) => !called.has(x));
  const ok = r.kind === "reply" && missing.length === 0 && (c.yes ?? null) === yes;
  if (ok) passed++;
  const got = [...called].join(", ") || "—";
  console.log(
    `${ok ? "✓" : "✗"} ${from + n}. ${c.ask} → ${got}${yes ? ` [Да: ${yes}]` : ""}${missing.length ? ` (нет: ${missing.join(", ")})` : ""}`,
  );
}
const pct = Math.round((passed / cases.length) * 100);
console.log(`\n${passed}/${cases.length} (${pct}%), расход API $${spent.toFixed(2)}`);
