import { openCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { drawGiveaway, listGiveaways } from "../core/giveaways";

/**
 * Розыгрыши по сроку (пара крона v3 `giveaways`, этап 8): приём кончился —
 * выбрать победителей, как это делает v3 без участия продавца. Победителям
 * уведомление ставит сам `giveaway_draw` (ключ на пару розыгрыш × покупатель),
 * продавцу — одно дело «Розыгрыш завершён» на розыгрыш. Два крона сразу:
 * `giveaway_draw` берёт строку под замок, второй получает fresh = false и
 * дела не открывает; дело всё равно одно по ключу.
 */
export type DueGiveaways = { drawn: number; failed: number };

export async function runDueGiveaways(
  db: V4Db,
  botIds: readonly string[],
  now: Date,
  staffOf: (botId: string) => Promise<readonly string[]>,
): Promise<DueGiveaways> {
  let drawn = 0;
  let failed = 0;
  for (const botId of botIds) {
    const due = (await listGiveaways(db, botId)).filter(
      (g) => g.status !== "drawn" && Date.parse(g.endsAt) <= now.getTime(),
    );
    if (!due.length) continue;
    const staff = await staffOf(botId);
    for (const g of due) {
      const r = await drawGiveaway(db, { botId, id: g.id, staff }, now);
      if (!r.ok) {
        failed++;
        continue;
      }
      if (!r.value.fresh) continue;
      drawn++;
      const c = await openCase(db, {
        botId,
        kind: "giveaway",
        dedupeKey: `giveaway:${g.id}`,
        by: "cron",
        detail: {
          giveaway_id: g.id,
          title: g.title,
          entered: r.value.result.entered,
          eligible: r.value.result.eligible,
          winners: r.value.result.winners.length,
        },
      });
      if (!c.ok) failed++;
    }
  }
  return { drawn, failed };
}
