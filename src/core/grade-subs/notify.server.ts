import { pageAll } from "@/core/db/page";
import type { TenantContext } from "@/core/tenant/resolve.server";
import {
  accessByClass,
  calendar,
  dueNotice,
  parseMarks,
  type GradeClass,
  type Notice,
  type NotifyMarks,
} from "./model";
import {
  MARKS_PREFIX,
  claimMark,
  markBlocked,
  readBlocked,
  readClassMaterials,
  readConfig,
  readPurchases,
  weekFilled,
} from "./store.server";

/** Одно сообщение покупателю: класс и что сказать. */
export type GradeNotice = { telegramId: number; cls: GradeClass; notice: Notice };

/** Итог отправки: дошло, нет, или покупатель заблокировал бота. */
export type SendOutcome = boolean | "blocked";

/** Общий бюджет прохода: крон идёт раз в 10 минут, остаток дойдёт в следующий. */
const BUDGET_MS = 60_000;

const NOTICE_FIELD: Record<Notice["kind"], keyof NotifyMarks> = {
  open: "open",
  warn: "warn",
  end: "end",
};

function markValue(n: Notice): string {
  return n.kind === "warn" ? `${n.week.key}:${n.daysLeft}` : n.week.key;
}

/** Все отметки магазина разом: покупатель:класс → отметки. */
async function readAllMarks(ctx: TenantContext): Promise<Map<string, NotifyMarks>> {
  const rows = await pageAll<{ key: string; value: string | null }>(
    (from, to) =>
      ctx.db
        .from("app_settings")
        .select("key, value")
        .like("key", `${MARKS_PREFIX}%`)
        .order("key")
        .range(from, to),
    "отметки подписок",
  );
  return new Map(rows.map((r) => [r.key.slice(MARKS_PREFIX.length), parseMarks(r.value)]));
}

/**
 * Сообщения подписчикам: «неделя открыта» (только если в неделе есть файлы),
 * «заканчивается» за 2 дня и в последний день, «закончилась». Каждое —
 * один раз: отметку ставит условная запись ДО отправки, шлёт только
 * выигравший; неудачная отправка не повторяется (сообщение могло дойти).
 */
export async function gradeNotices(
  ctx: TenantContext,
  send: (n: GradeNotice) => Promise<SendOutcome>,
  now = Date.now(),
): Promise<{ sent: number; failed: number; due: number; blocked: number; outOfTime?: true }> {
  const started = Date.now();
  const out: { sent: number; failed: number; due: number; blocked: number; outOfTime?: true } = {
    sent: 0,
    failed: 0,
    due: 0,
    blocked: 0,
  };
  const cfg = await readConfig(ctx);
  if (!cfg.classes.length || !cfg.quarters.length) return out;
  const weeks = calendar(cfg, ctx.timezone);
  const purchases = await readPurchases(ctx, cfg);
  if (purchases.size === 0) return out;
  const marks = await readAllMarks(ctx);
  // Заблокировавшим бота не пишем: дойти не может. Снимет отметку их /start.
  const blocked = await readBlocked(ctx);
  const materials = new Map(
    await Promise.all(
      cfg.classes.map(async (c) => [c.id, await readClassMaterials(ctx, c.id)] as const),
    ),
  );
  const byId = new Map(cfg.classes.map((c) => [c.id, c]));
  for (const [telegramId, list] of [...purchases].sort((a, b) => a[0] - b[0])) {
    if (blocked.has(telegramId)) continue;
    let stop = false;
    for (const [classId, acc] of accessByClass(weeks, list)) {
      const cls = byId.get(classId);
      const all = materials.get(classId);
      if (!cls || !all) continue;
      const notice = dueNotice(weeks, acc, marks.get(`${telegramId}:${classId}`) ?? {}, now, (w) =>
        weekFilled(all, classId, w.key),
      );
      if (!notice) continue;
      out.due++;
      if (Date.now() - started > BUDGET_MS) {
        out.outOfTime = true;
        continue;
      }
      if (
        !(await claimMark(ctx, telegramId, classId, NOTICE_FIELD[notice.kind], markValue(notice)))
      )
        continue;
      let r: SendOutcome = false;
      try {
        r = await send({ telegramId, cls, notice });
      } catch {
        r = false;
      }
      if (r === true) out.sent++;
      else if (r === "blocked") {
        out.blocked++;
        await markBlocked(ctx, telegramId, new Date(now));
        stop = true;
      } else out.failed++;
      if (stop) break;
    }
  }
  return out;
}
