import { seatKey } from "@/core/builder/engine/blocks/seats";
import type { Row } from "@/core/builder/engine";
import { loadSpec } from "@/core/builder/live.server";
import type { BotSpec } from "@/core/builder/spec";
import { builderStore } from "@/core/builder/store.server";
import { validateInitData } from "@/core/storefront/init-data";
import { servedByV2 } from "@/core/tenant/directory";
import type { TenantContext } from "@/core/tenant/resolve.server";

/**
 * Схема мест «Своего бота» в приложении внутри чата. Гость Telegram видит места одной таблицы и
 * какие заняты. Отдаётся только таблица, которую называет шаг seats.pick запущенного бота, и
 * только её поля места, ряда и цены: подменой адреса чужие таблицы (заявки, телефоны) не прочитать.
 */
export interface SeatsQuery {
  table: string;
  label: string;
  price?: string | undefined;
  group?: string | undefined;
  ns: string;
}

export type SeatsLayout =
  | { ok: false; reason: "off" | "auth" | "expired" | "unknown" }
  | {
      ok: true;
      seats: Array<{ label: string; group: string; price: number | null }>;
      taken: string[];
      mine: string[];
    };

/** Шаг seats.pick запущенного бота с этими же таблицей и полями. */
export function seatStep(spec: BotSpec, q: SeatsQuery): boolean {
  return Object.values(spec.steps).some((s) => {
    if (s.type !== "block" || s.block !== "seats.pick") return false;
    const p = s.params ?? {};
    return (
      (p.table ?? "seats") === q.table &&
      (p.label ?? "seat") === q.label &&
      (p.price ?? undefined) === q.price &&
      (p.group ?? undefined) === q.group
    );
  });
}

export async function seatsLayout(
  ctx: TenantContext,
  initData: string,
  q: SeatsQuery,
): Promise<SeatsLayout> {
  const version = ctx.tenant.settings.builder?.live_version;
  if (!servedByV2(ctx.tenant) || !ctx.tenant.settings.builder_on || !version)
    return { ok: false, reason: "off" };
  const v = validateInitData(initData, ctx.secrets.telegramToken());
  if (!v.ok) return { ok: false, reason: v.reason === "expired" ? "expired" : "auth" };
  const spec = await loadSpec(ctx, version);
  if (!seatStep(spec, q)) return { ok: false, reason: "unknown" };
  const store = builderStore(ctx);
  const rows: Row[] = [];
  // Постранично до конца таблицы: схема без молчаливой обрезки.
  for (let offset = 0; ; offset += 200) {
    const page = await store.listRecords(q.table, { offset, limit: 200 });
    rows.push(...page.map((r) => r.row));
    if (page.length < 200) break;
  }
  const [claimed, conv] = await Promise.all([
    store.claimedKeys(`seat:${q.ns}:`),
    store.getConversation(String(v.user.id)),
  ]);
  let mine: string[] = [];
  try {
    const hold = JSON.parse(String(conv?.vars._hold ?? "null")) as {
      ns?: string;
      seats?: string[];
    } | null;
    if (hold?.ns === q.ns && Array.isArray(hold.seats)) mine = hold.seats;
  } catch {
    // нет своей брони
  }
  const seats = rows.flatMap((r) => {
    const label = r[q.label];
    if (typeof label !== "string" && typeof label !== "number") return [];
    const price = q.price ? Number(r[q.price]) : NaN;
    return [
      {
        label: String(label),
        group: q.group ? String(r[q.group] ?? "") : "",
        price: Number.isFinite(price) ? price : null,
      },
    ];
  });
  return {
    ok: true,
    seats,
    taken: seats
      .filter((s) => claimed.has(seatKey(q.ns, s.label)) && !mine.includes(s.label))
      .map((s) => s.label),
    mine,
  };
}
