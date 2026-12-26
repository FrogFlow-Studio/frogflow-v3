import { randomBytes } from "node:crypto";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { UserError } from "@/core/i18n/user-error";
import { serverFailure } from "@/lib/server-failure";
import { applyFilter, MAILS, reachable } from "./clients.server";
import { builderDb } from "./db";
import type { Row, Vars } from "./engine";
import { utcOffset } from "./engine/clock";
import {
  clientOffset,
  dueFor,
  mailIssues,
  mailJobPrefix,
  MAIL_STEP,
  startsAt,
  type Mail,
  type MailBody,
} from "./mail";
import type { BotSpec } from "./spec";

/**
 * Рассылки «Своего бота». Каждому получателю заводится одна задача в очереди с ключом из номера
 * рассылки и номера чата: второй такой база не примет, а взятую задачу второй раз не возьмёт
 * никто. Поэтому сообщение уходит клиенту не больше одного раза.
 */

type Ctx = Pick<TenantContext, "db" | "tenant" | "timezone">;

const PAGE = 500;
const LEASE_MS = 60_000;
const LIST = 30;

const fail = (what: string, error: { message: string }) =>
  serverFailure(`Конструктор, рассылка, ${what}: ${error.message}`);
const records = (ctx: Ctx) => builderDb(ctx.db).from("records");
const asMail = (data: Row) => data as unknown as Mail;
const asRow = (m: Mail) => m as unknown as Row;

export async function getMail(ctx: Ctx, id: string): Promise<Mail | null> {
  const { data, error } = await records(ctx)
    .select("data")
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", MAILS)
    .eq("ref", id)
    .maybeSingle();
  if (error) throw fail("чтение", error);
  return data && asMail(data.data);
}

/** Рассылки от новых к старым; убранные черновики не показываем. */
export async function listMails(
  ctx: Ctx,
  before?: number,
): Promise<{ mails: Array<Mail & { row: number }>; more: boolean }> {
  let q = records(ctx)
    .select("id, data")
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", MAILS)
    .is("data->>removed", null)
    .order("id", { ascending: false })
    .limit(LIST + 1);
  if (before) q = q.lt("id", before);
  const { data, error } = await q;
  if (error) throw fail("список", error);
  return {
    mails: data.slice(0, LIST).map((r) => ({ ...asMail(r.data), row: r.id })),
    more: data.length > LIST,
  };
}

/** Записать рассылку, если её никто не поменял с чтения. null — поменяли. */
async function store(ctx: Ctx, was: Mail, next: Partial<Mail> | Mail): Promise<Mail | null> {
  const mail = JSON.parse(JSON.stringify({ ...was, ...next, rev: was.rev + 1 })) as Mail;
  const { data, error } = await records(ctx)
    .update({ data: asRow(mail) })
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", MAILS)
    .eq("ref", was.id)
    .eq("data->>rev", String(was.rev))
    .select("id");
  if (error) throw fail("запись", error);
  return data.length ? mail : null;
}

/** Поменять рассылку поверх чужих правок. null из change — менять уже нечего. */
export async function changeMail(
  ctx: Ctx,
  id: string,
  change: (m: Mail) => Partial<Mail> | null,
): Promise<Mail | null> {
  for (let i = 0; i < 8; i++) {
    const now = await getMail(ctx, id);
    const next = now && change(now);
    if (!now || !next) return null;
    const saved = await store(ctx, now, next);
    if (saved) return saved;
  }
  throw serverFailure("Конструктор, рассылка: запись всё время занята");
}

const gone = () =>
  new UserError("err.builder.mailGone", "Рассылка уже ушла или отменена. Обновите страницу.");

/** Черновик: новый или поверх прежнего. */
export async function saveMail(ctx: Ctx, id: string | null, body: MailBody, by: string) {
  if (id) {
    // Поля, которые владелец убрал, должны исчезнуть, поэтому тело кладём целиком.
    const saved = await changeMail(ctx, id, (m) =>
      m.status === "draft"
        ? {
            text: body.text,
            media: body.media,
            buttons: body.buttons,
            filter: body.filter,
            at: body.at,
            byClient: body.byClient,
            quiet: body.quiet,
            by,
          }
        : null,
    );
    if (!saved) throw gone();
    return saved;
  }
  const mail: Mail = {
    ...body,
    id: randomBytes(5).toString("hex"),
    rev: 1,
    status: "draft",
    by,
    created: new Date().toISOString(),
    total: 0,
    sent: 0,
    blocked: 0,
    failed: 0,
    skipped: 0,
  };
  const { error } = await records(ctx).insert({
    bot_id: ctx.tenant.id,
    table_key: MAILS,
    data: asRow(mail),
  });
  if (error) throw fail("черновик", error);
  return mail;
}

/** Убрать черновик из списка. */
export async function removeMail(ctx: Ctx, id: string): Promise<void> {
  const done = await changeMail(ctx, id, (m) =>
    m.status === "draft" ? ({ status: "canceled", removed: "1" } as Partial<Mail>) : null,
  );
  if (!done) throw gone();
}

/** Отправить сейчас или поставить на время. Второе нажатие ничего не меняет. */
export async function startMail(ctx: Ctx, id: string, spec: BotSpec, now = new Date()) {
  const saved = await changeMail(ctx, id, (m) => {
    if (m.status !== "draft") return null;
    const issues = mailIssues(m, spec, now, utcOffset(ctx.timezone));
    if (issues.length === 1 && issues[0] === "step")
      throw new UserError(
        "err.builder.mailStep",
        "Кнопка ведёт в шаг, которого нет в запущенном боте. Запустите новую версию бота.",
      );
    if (issues.length)
      throw new UserError(
        "err.builder.mailIssues",
        "Рассылка не готова: проверьте текст, кнопки и время.",
      );
    return { status: m.at ? "scheduled" : "filling", started: now.toISOString() };
  });
  if (!saved) throw gone();
  return saved;
}

/** Остановить: кому не успели, тем не уйдёт. Ушедшее вернуть нельзя. */
export async function cancelMail(ctx: Ctx, id: string): Promise<Mail> {
  const saved = await changeMail(ctx, id, (m) =>
    ["scheduled", "filling", "sending"].includes(m.status)
      ? { status: "canceled", finished: new Date().toISOString() }
      : null,
  );
  if (!saved) throw gone();
  await dropJobs(ctx, id);
  return saved;
}

async function dropJobs(ctx: Ctx, id: string) {
  const { error } = await builderDb(ctx.db)
    .from("jobs")
    .delete()
    .eq("bot_id", ctx.tenant.id)
    .like("key", `${mailJobPrefix(id)}%`);
  if (error) throw fail("очередь", error);
}

/** Сколько получателей ещё в очереди. */
export async function jobsLeft(ctx: Ctx, id: string): Promise<number> {
  const { count, error } = await builderDb(ctx.db)
    .from("jobs")
    .select("key", { count: "exact", head: true })
    .eq("bot_id", ctx.tenant.id)
    .like("key", `${mailJobPrefix(id)}%`);
  if (error) throw fail("очередь", error);
  return count ?? 0;
}

/** Рассылки, у которых есть работа. */
export async function activeMails(ctx: Ctx): Promise<Mail[]> {
  const { data, error } = await records(ctx)
    .select("data")
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", MAILS)
    .in("data->>status", ["scheduled", "filling", "sending"])
    .order("id");
  if (error) throw fail("активные", error);
  return data.map((r) => asMail(r.data));
}

/**
 * Собрать получателей в очередь. Пока список не полон, никому ничего не уходит: повтор после
 * сбоя спокойно доложит остальных. Возвращает рассылку, когда список готов.
 */
export async function fillMail(ctx: Ctx, start: Mail, until: number): Promise<Mail | null> {
  const shop = utcOffset(ctx.timezone);
  if (start.status === "scheduled") {
    const at = startsAt(start, shop);
    if (at && at.getTime() > Date.now()) return null;
  }
  if (start.lease && Date.parse(start.lease) > Date.now()) return null;
  const lease = () => new Date(Date.now() + LEASE_MS).toISOString();
  // Двое сразу: запись с условием на rev выиграет один.
  let mail = await store(ctx, start, { status: "filling", lease: lease() });
  while (mail) {
    if (Date.now() > until) {
      await store(ctx, mail, { lease: undefined });
      return null;
    }
    const { data, error } = await reachable(
      applyFilter(builderDb(ctx.db).from("conversations").select("chat_id, vars"), mail.filter),
    )
      .eq("bot_id", ctx.tenant.id)
      .gt("chat_id", mail.cursor ?? "")
      .order("chat_id")
      .limit(PAGE);
    if (error) throw fail("получатели", error);
    if (data.length) {
      const now = new Date();
      const body = mail;
      const { error: e } = await builderDb(ctx.db)
        .from("jobs")
        .upsert(
          data.map((c) => ({
            bot_id: ctx.tenant.id,
            key: `${mailJobPrefix(body.id)}${c.chat_id}`,
            chat_id: c.chat_id,
            step: MAIL_STEP,
            at: dueFor(body, now, shop, clientOffset(c.vars as Vars, shop)).toISOString(),
          })),
          { onConflict: "bot_id,key", ignoreDuplicates: true },
        );
      if (e) throw fail("очередь", e);
    }
    if (data.length === PAGE) {
      mail = await store(ctx, mail, { cursor: data.at(-1)!.chat_id, lease: lease() });
      continue;
    }
    const total = await jobsLeft(ctx, mail.id);
    const ready: Mail | null = await store(ctx, mail, {
      status: total ? "sending" : "done",
      total,
      lease: undefined,
      ...(total ? {} : { finished: new Date().toISOString() }),
    });
    // Пока собирали, рассылку остановили: собранное убираем.
    if (!ready) await dropIfStopped(ctx, mail.id);
    return ready?.status === "sending" ? ready : null;
  }
  await dropIfStopped(ctx, start.id);
  return null;
}

async function dropIfStopped(ctx: Ctx, id: string) {
  if ((await getMail(ctx, id))?.status === "canceled") await dropJobs(ctx, id);
}

/** Прибавить к итогам; пустая очередь закрывает рассылку. */
export async function countMail(
  ctx: Ctx,
  id: string,
  add: Pick<Mail, "sent" | "blocked" | "failed" | "skipped">,
): Promise<void> {
  const left = await jobsLeft(ctx, id);
  if (left && !Object.values(add).some(Boolean)) return;
  await changeMail(ctx, id, (m) => ({
    sent: m.sent + add.sent,
    blocked: m.blocked + add.blocked,
    failed: m.failed + add.failed,
    skipped: m.skipped + add.skipped,
    ...(!left && m.status === "sending"
      ? { status: "done" as const, finished: new Date().toISOString() }
      : {}),
  }));
}

/** Отметка «этот клиент нажал кнопку рассылки»: считаем людей, а не нажатия. */
export const mailHitKey = (id: string, chat: string) => `mailhit:${id}:${chat}`;

/** Сколько человек нажали кнопку каждой рассылки. */
export async function mailHits(ctx: Ctx, ids: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  await Promise.all(
    ids.map(async (id) => {
      const { count, error } = await builderDb(ctx.db)
        .from("claims")
        .select("key", { count: "exact", head: true })
        .eq("bot_id", ctx.tenant.id)
        .like("key", `mailhit:${id}:%`);
      if (error) throw fail("нажатия", error);
      out[id] = count ?? 0;
    }),
  );
  return out;
}
