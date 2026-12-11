import { maskName, type PublicGiveaway } from "@/core/giveaways/public";
import type { V4Db } from "@/v4/core/db";
import { publicGiveaway as v4PublicGiveaway } from "@/v4/core/giveaways";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Итоги розыгрыша магазина на v4 (092) в том же виде, что у v3: имена
 * победителей — только маска, ключи покупателей наружу не уходят. null — нет такого.
 */
export async function v4StoreGiveaway(
  db: V4Db,
  botId: string,
  id: string,
): Promise<PublicGiveaway | null> {
  if (!UUID.test(id)) return null;
  const g = await v4PublicGiveaway(db, botId, id.toLowerCase());
  if (!g) return null;
  return {
    id: g.id,
    title: g.title,
    prize: g.prize,
    conditions: g.conditions,
    endsAt: g.endsAt,
    status: g.status,
    entered: g.entries,
    winnersCount: g.winners,
    result: g.result
      ? {
          drawnAt: g.result.drawnAt,
          seed: g.result.seed,
          listHash: g.result.listHash,
          eligible: g.result.eligible,
          winners: g.winnerNames.map((n) => maskName(n)),
        }
      : null,
  };
}
