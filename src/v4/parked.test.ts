import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readFileSync as readOperatorApi } from "node:fs";

const FILES = [
  "src/v4/channels/adapt.ts",
  "src/v4/channels/dispatch.server.ts",
  "src/v4/channels/gateway.server.ts",
  "src/v4/channels/buyer.ts",
  "src/v4/core/depth.ts",
  "src/v4/transfer/shop-carry.ts",
];

describe("отложенное до отдельного да", () => {
  it("каналы и шлюзы не зовут живую модель и не пишут флаг v4", () => {
    for (const f of FILES) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toContain("anthropic.server");
      expect(src, f).not.toContain("speech.server");
      expect(src, f).not.toMatch(/served_by\s*[:=]\s*["']v4["']/);
    }
  });

  it("кроны v4 в расписании, ветка v4 не собирается, флаг не записывается", () => {
    const vercel = readFileSync("vercel.json", "utf8");
    // Кроны v4 в расписании: без магазинов served_by = "v4" они в базу не ходят (runV4Cron).
    const v4Crons = (JSON.parse(vercel).crons as { path: string }[])
      .map((c) => c.path)
      .filter((p) => p.startsWith("/api/v4/cron/"))
      .map((p) => p.slice("/api/v4/cron/".length))
      .sort();
    // comments не по расписанию: в Direct по комментарию пишет Zernio (решение 06.12).
    expect(v4Crons).toEqual([
      "inbox",
      "jobs",
      "morning",
      "notify-digest",
      "notify-now",
      "tick",
      "vip-count",
    ]);
    const git = JSON.parse(vercel).git.deploymentEnabled as Record<string, boolean>;
    expect(git["**"]).toBe(false);
    expect(git.master).toBe(true);
    expect(git.v4).toBe(false);
    expect(vercel).toContain('"/api/cron/broadcast"');
    expect(readOperatorApi("src/routes/api/operator/bots.ts", "utf8")).toContain(
      'served_by: z.enum(["v1", "v2"])',
    );
    const bots = readFileSync("src/routes/api/operator/bots.ts", "utf8");
    expect(bots).toContain('z.enum(["v1", "v2"])');
    const clients = readFileSync("src/app/operator/clients.functions.ts", "utf8");
    expect(clients).toContain('z.enum(["v1", "v2"])');
  });

  it("вебхук v4 спит впереди ветки v2 и не занимает заявку v3", () => {
    const tg = readFileSync("src/routes/api/telegram.$botId.ts", "utf8");
    const v4At = tg.indexOf("queueV4Telegram");
    const claimAt = tg.indexOf("claimTelegramUpdate");
    expect(v4At).toBeGreaterThan(-1);
    expect(v4At).toBeLessThan(claimAt);
    // v4 ставит событие в очередь до строки журнала v3 (zernio_logs) и отвечает сразу.
    const intake = readFileSync("src/channels/zernio/intake.server.ts", "utf8");
    expect(intake).toContain("queueV4Zernio");
    expect(intake.indexOf("queueV4Zernio")).toBeLessThan(intake.indexOf('from("zernio_logs")'));
    for (const f of [
      "src/routes/api/stripe.$botId.ts",
      "src/routes/api/kaspi.$botId.ts",
      "src/routes/api/nowpayments.$botId.ts",
      "src/routes/api/prodamus.$botId.ts",
      "src/routes/api/robokassa.$botId.$action.ts",
    ]) {
      expect(readFileSync(f, "utf8"), f).toContain("handleV4Gateway");
    }
  });
});
