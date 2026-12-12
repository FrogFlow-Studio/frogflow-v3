import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CRON_PARITY } from "./cron-parity";

/**
 * Каждая работа крона v3 записана в CRON_PARITY (этап 8): новая работа в
 * `cron.$job.ts` без ответа «что с ней у магазина v4» роняет тест. Список
 * «пары ещё нет» держим точным — он должен только сокращаться.
 */
const SRC = readFileSync("src/routes/api/cron.$job.ts", "utf8");
const COMBINED = ["broadcast", "cart-reminder", "fulfillment-reminder"];
/** Безымянный результат `results[t.id]` в блоке, где есть и другие работы. */
const BARE: Record<string, string> = { "ensure-webhook": "telegram" };

function cronWorks(src: string): string[] {
  const body = src.slice(src.indexOf("switch (params.job)"));
  const blocks = body.split(/\n\s+case "/).slice(1);
  const out = new Set<string>();
  for (const block of blocks) {
    const job = block.slice(0, block.indexOf('"'));
    if (COMBINED.includes(job) && job !== COMBINED.at(-1)) continue; // общий блок — у последнего
    if (job === COMBINED.at(-1)) {
      let cur: string | null = null;
      for (const line of block.split("\n")) {
        const top = line.match(/^\s+"?(broadcast|cart-reminder|fulfillment-reminder)"?: /);
        if (top) {
          cur = top[1]!;
          if (!/async/.test(line)) out.add(cur);
          continue;
        }
        const sub = line.match(/^\s+(\w+): (await|jobs\.)/);
        if (cur && sub) out.add(`${cur}:${sub[1]}`);
      }
      continue;
    }
    const keys = new Set<string>();
    for (const m of block.matchAll(/results\.(\w+) =/g)) if (m[1] !== "budget") keys.add(m[1]!);
    for (const m of block.matchAll(/results\[`\$\{t\.id\}:(\w+)`\]/g)) keys.add(m[1]!);
    for (const m of block.matchAll(/\bid: "(\w+)"/g)) keys.add(m[1]!);
    if (/results\[t\.id\] =/.test(block) && keys.size) keys.add(BARE[job] ?? "main");
    if (!keys.size) out.add(job);
    for (const k of keys) out.add(`${job}:${k}`);
  }
  return [...out].sort();
}

describe("пары кронов v3 → v4", () => {
  const works = cronWorks(SRC);

  it("крон v3 прочитан (не пустой разбор)", () => {
    expect(works.length).toBeGreaterThan(40);
    expect(works).toContain("giveaways");
    expect(works).toContain("fulfillment-reminder:winback");
  });

  it("у каждой работы крона v3 есть запись", () => {
    expect(works.filter((w) => !(w in CRON_PARITY))).toEqual([]);
  });

  it("лишних записей нет", () => {
    expect(Object.keys(CRON_PARITY).filter((k) => !works.includes(k))).toEqual([]);
  });

  it("пары ещё нет — точный список (сделали — запись меняется на v4)", () => {
    const todo = Object.entries(CRON_PARITY)
      .filter(([, p]) => p.status === "todo")
      .map(([k]) => k)
      .sort();
    expect(todo).toEqual([
      "broadcast:overdueTickets",
      "broadcast:whatsapp",
      "course-lives",
      "ensure-webhook:avatar",
      "ensure-webhook:ice_breakers",
      "ensure-webhook:telegram",
      "fulfillment-reminder:birthdays",
      "fulfillment-reminder:marketplace",
      "fulfillment-reminder:reviewAsk",
      "fulfillment-reminder:saleEnding",
      "fulfillment-reminder:similar",
      "fulfillment-reminder:subscriptions",
      "fulfillment-reminder:webReminders",
      "fulfillment-reminder:winback",
      "health:channelGuard",
      "health:morning",
      "health:zernio",
      "retention:deletion",
      "retention:retention",
      "subscriptions:renewals",
      "subscriptions:sheet",
      "subscriptions:trials",
    ]);
  });
});
