import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { liveReady } from "./live";

/**
 * Проверочные ходы из настоящих переписок магазина
 * (core/consultant/pricelist/eval/replay.ts). Набор — данные покупателей, в
 * репозитории его нет; путь к файлу передаётся явно:
 *
 *   REPLAY_CASES=/mnt/project-files/bovi/eval-cases.json npx vitest run tests/integration/consultant-replay.test.ts
 *
 * Без ключей — только оценка записанных ответов бота («как было»): бесплатно,
 * без базы и модели. С REPLAY_LIVE=1, REPLAY_BOT=<bot_id>, ANTHROPIC_API_KEY и
 * ключами базы — те же ходы через движок по прайсу («как стало»), стоит денег:
 * REPLAY_MODEL (по умолчанию Sonnet 5, как у BOVI), REPLAY_MAX_USD (1 $),
 * REPLAY_ONLY — id ходов через запятую, REPLAY_CHANNEL — канал диалогов
 * (instagram по умолчанию: BOVI в Direct). Отчёты — в REPLAY_OUT.
 */
const casesPath = process.env.REPLAY_CASES;
const live =
  Boolean(casesPath) &&
  liveReady &&
  process.env.REPLAY_LIVE === "1" &&
  Boolean(process.env.ANTHROPIC_API_KEY && process.env.REPLAY_BOT);

async function loadCases() {
  const { parseReplayCases } = await import("@/core/consultant/pricelist/eval/replay");
  const all = parseReplayCases(JSON.parse(readFileSync(casesPath!, "utf8")));
  const only = process.env.REPLAY_ONLY?.split(",").map((s) => s.trim());
  return only ? all.filter((c) => only.includes(c.id)) : all;
}

function outDir(): string {
  const dir = process.env.REPLAY_OUT || join(tmpdir(), "consultant-replay");
  mkdirSync(dir, { recursive: true });
  return dir;
}

describe.skipIf(!casesPath)("ходы из настоящих переписок", () => {
  it("записанные ответы бота: оценка «как было»", async () => {
    const { checkReplay, recordedReply, replayReport } =
      await import("@/core/consultant/pricelist/eval/replay");
    const cases = await loadCases();
    expect(cases.length).toBeGreaterThan(0);
    const results = cases.map((c) => checkReplay(c, recordedReply(c)));
    const path = join(outDir(), "recorded.md");
    writeFileSync(path, replayReport("Записанные ответы бота", results));
    console.log(`[replay] записанные ответы: ${path}`);
  });

  it.skipIf(!live)(
    "движок по прайсу на тех же ходах: «как стало»",
    async () => {
      const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
      const { loadPricelistData } = await import("@/core/consultant/pricelist/engine.server");
      const { evalModelCall } = await import("@/core/consultant/pricelist/eval/run.server");
      const { replayLive } = await import("@/core/consultant/pricelist/eval/replay.server");
      const { replayReport } = await import("@/core/consultant/pricelist/eval/replay");
      const tenant = await resolveTenant({ by: "id", value: process.env.REPLAY_BOT! });
      expect(tenant, "магазин не найден").toBeTruthy();
      const data = await loadPricelistData(tenantContext(tenant!));
      expect(data.catalog.length, "у магазина нет прайса").toBeGreaterThan(0);
      const model = process.env.REPLAY_MODEL || "claude-sonnet-5";
      const { call, spent } = evalModelCall(process.env.ANTHROPIC_API_KEY!, model);
      const maxUsd = Number(process.env.REPLAY_MAX_USD ?? 1);
      const results = [];
      for (const c of await loadCases()) {
        if (spent() >= maxUsd) break;
        results.push(
          await replayLive(data, c, call, {
            spent,
            channel: process.env.REPLAY_CHANNEL || "instagram",
          }),
        );
      }
      const dir = outDir();
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      writeFileSync(join(dir, `${stamp}.json`), JSON.stringify({ model, results }, null, 2));
      const ms = results.map((r) => r.ms).sort((a, b) => a - b);
      const p = (q: number) => ms[Math.min(ms.length - 1, Math.floor(q * ms.length))] ?? 0;
      const report =
        replayReport(`Движок по прайсу, ${model}`, results) +
        `\nРасход: ${spent().toFixed(3)} $ за ${results.length} ходов, ` +
        `время ответа: медиана ${(p(0.5) / 1000).toFixed(1)} с, 90% — ${(p(0.9) / 1000).toFixed(1)} с.\n`;
      writeFileSync(join(dir, `${stamp}.md`), report);
      console.log(`[replay] отчёт: ${join(dir, `${stamp}.md`)}`);
    },
    60 * 60_000,
  );
});
