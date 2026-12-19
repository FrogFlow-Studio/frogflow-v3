#!/usr/bin/env node
/**
 * Банк примеров живых менеджеров из выгрузки Zernio — для одобрения (этап 4
 * переделки консультанта, 19.12). Ничего не отправляет и в базу не пишет.
 *
 * Вход — файл, который сделал scripts/zernio-export-dialogs.mjs (JSON Lines,
 * уже без телефонов, ников, почты и ссылок). Выход — банк пар «покупатель
 * написал → менеджер ответил», имена в обращениях убраны, все пары
 * неодобренные (approved: false). Владелец просматривает банк и отмечает
 * пары, которые годятся образцом; в работу идут только одобренные.
 *
 * Запуск:
 *   node scripts/consultant-examples.ts --in bovi-zernio-export.jsonl --out bovi-examples.json
 *
 * Файлы с перепиской держите в общей папке проекта (/mnt/project-files/bovi/),
 * не в репозитории.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  type ExampleBank,
  type ExportLine,
  examplesFromExport,
} from "../src/core/consultant/pricelist/examples.ts";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce<string[][]>(
      (acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] ?? ""]] : acc),
      [],
    ),
);
if (!args.in || !args.out) {
  console.error("Нужно: --in <выгрузка.jsonl> --out <банк.json>");
  process.exit(1);
}

const lines: ExportLine[] = [];
let broken = 0;
for (const raw of readFileSync(args.in, "utf8").split("\n")) {
  if (!raw.trim()) continue;
  try {
    lines.push(JSON.parse(raw) as ExportLine);
  } catch {
    broken++;
  }
}
const examples = examplesFromExport(lines);
const bank: ExampleBank = { version: 1, examples };
writeFileSync(args.out, JSON.stringify(bank, null, 2) + "\n");
const managers = lines.filter((l) => l.who === "manager").length;
console.error(
  `строк: ${lines.length} (битых ${broken}), ответов менеджера: ${managers}, пар в банке: ${examples.length} — все на одобрение`,
);
