import { clientFiles } from "@/core/builder/spec/files";
import { serviceDb } from "@/core/db/client.server";
import { answersOf } from "@/core/builder/answers";
import {
  chatFile,
  chatLog,
  clientRows,
  countAudience,
  eraseClient,
  getClient,
  listClients,
  patchClient,
  visits,
  type ClientQuery,
} from "@/core/builder/clients.server";
import { funnelOf, sourcesOf, type ClientFilter } from "@/core/builder/clients";
import { ASSIGNED, OFF } from "@/core/builder/engine/engine";
import type { Row } from "@/core/builder/engine";
import type { MailBody } from "@/core/builder/mail";
import {
  cancelMail,
  getMail,
  listMails,
  mailHits,
  removeMail,
  saveMail,
  startMail,
} from "@/core/builder/mail.server";
import { loadSpec } from "@/core/builder/live.server";
import type { BotSpec, Lang, Media } from "@/core/builder/spec";
import { UserError } from "@/core/i18n/user-error";
import { inboxAssignees } from "@/core/inbox/inbox";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { adminT } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";
import { assertBuilderOn } from "./builder.server";
import { stepTitle } from "./builder/labels";
import { assertClientMine, rowFile } from "./builder-rows.server";
import { cellOf, describe, specs } from "./builder-tables.server";

/** Клиенты, переписка, рассылки и отчёты «Своего бота» в админке. */

const DAY = 86_400_000;

const notLive = () =>
  new UserError(
    "err.builder.notLive",
    "Бот сейчас не запущен, ответ клиенту не уйдёт. Запустите бота и нажмите ещё раз.",
  );
const noClient = () =>
  new UserError("err.builder.noClient", "Такого клиента у бота нет. Обновите страницу.");

/** Версия, с которой бот сейчас отвечает: без неё написать клиенту нечем. */
export function live(ctx: TenantContext): number {
  assertBuilderOn(ctx);
  const version = ctx.tenant.settings.builder?.live_version;
  if (!version || !ctx.tenant.telegramTokenEnc) throw notLive();
  return version;
}

export async function telegram(ctx: TenantContext) {
  const { api } = await import("./customer-notify.server");
  return api(ctx);
}

/** Страница переписки для браузера: номер файла в Telegram остаётся на сервере. */
async function talk(ctx: TenantContext, chat: string, before?: number) {
  const { lines, more } = await chatLog(ctx, chat, before);
  return { lines: lines.map(({ file, ...line }) => ({ ...line, file: Boolean(file) })), more };
}

/** Описание для показа: запущенное, а до первого запуска черновик. */
const shown = async (ctx: TenantContext): Promise<BotSpec | null> =>
  (await specs(ctx)).at(-1) ?? null;

const team = (ctx: TenantContext) =>
  inboxAssignees(ctx).map(({ username, name }) => ({ username, name: name ?? username }));

export async function builderClients(ctx: TenantContext, query: ClientQuery, offset: number) {
  assertBuilderOn(ctx);
  const spec = await shown(ctx);
  const tags = Object.assign({}, ...(await specs(ctx)).map((x) => x.tags ?? {})) as Record<
    string,
    string
  >;
  return { ...(await listClients(ctx, spec, query, offset)), team: team(ctx), tags };
}

export async function builderClient(ctx: TenantContext, chat: string, locale: string) {
  assertBuilderOn(ctx);
  const [all, found] = await Promise.all([specs(ctx), getClient(ctx, chat)]);
  if (!found) throw noClient();
  const spec = all.at(-1) ?? null;
  const lang = spec?.bot.languages.find((l) => l === locale) ?? spec?.bot.defaultLanguage;
  const [log, records] = await Promise.all([talk(ctx, chat), clientRows(ctx, chat)]);
  return {
    client: found.client,
    answers: spec && lang ? answersOf(spec, found.vars, lang as Lang) : [],
    rows: records.rows.map((r) => {
      const table = describe(all, r.table);
      return {
        id: r.id,
        at: r.at,
        table: { key: table.key, label: table.label },
        cells: table.columns.flatMap((c) => {
          const text = cellOf(r.data, c.key);
          return text ? [{ ...c, text }] : [];
        }),
      };
    }),
    moreRows: records.more,
    log,
    team: team(ctx),
    tags: Object.assign({}, ...all.map((x) => x.tags ?? {})) as Record<string, string>,
    live: Boolean(ctx.tenant.settings.builder?.live_version && ctx.tenant.telegramTokenEnc),
  };
}

export async function builderChatLog(ctx: TenantContext, chat: string, before: number) {
  assertBuilderOn(ctx);
  return talk(ctx, chat, before);
}

/** Ответ клиенту из панели. Ничей клиент закрепляется за тем, кто ответил первым. */
export async function replyToClient(
  ctx: TenantContext,
  chat: string,
  msg: { text: string; media?: Media | undefined },
  by: string,
) {
  const version = live(ctx);
  const { builderReply } = await import("@/channels/telegram/builder/handle.server");
  const result = await builderReply(ctx, await telegram(ctx), version, chat, msg, by);
  if (result === "sent" && team(ctx).some((x) => x.username === by))
    await patchClient(ctx, chat, (vars) => (vars[ASSIGNED] ? vars : { ...vars, [ASSIGNED]: by }));
  return result;
}

/** Дальше клиенту снова отвечает бот. */
export async function returnClient(ctx: TenantContext, chat: string, actor: string) {
  const version = live(ctx);
  const { builderOwnerAction } = await import("@/channels/telegram/builder/handle.server");
  return builderOwnerAction(ctx, await telegram(ctx), version, `own:bot:${chat}`, actor);
}

export type ClientChange =
  | { kind: "assign"; to: string | null }
  | { kind: "tag"; tag: string; on: boolean }
  | { kind: "mail"; on: boolean };

export async function changeClient(ctx: TenantContext, chat: string, change: ClientChange) {
  assertBuilderOn(ctx);
  if (change.kind === "assign" && change.to && !team(ctx).some((x) => x.username === change.to))
    throw new UserError("err.builder.noSeller", "Такого сотрудника в команде нет.");
  if (change.kind === "tag") {
    const known = (await specs(ctx)).some((s) => Object.hasOwn(s.tags ?? {}, change.tag));
    if (!known && change.on)
      throw new UserError("err.builder.noTag", "Такой метки у бота нет. Обновите страницу.");
  }
  const done = await patchClient(ctx, chat, (vars) => {
    if (change.kind === "tag") {
      const tags = { ...((vars.tags as Row | undefined) ?? {}) };
      if (change.on) tags[change.tag] = true;
      else delete tags[change.tag];
      return { ...vars, tags };
    }
    const next = { ...vars };
    if (change.kind === "assign") {
      if (change.to) next[ASSIGNED] = change.to;
      else delete next[ASSIGNED];
    } else if (change.on) delete next[OFF];
    else next[OFF] = true;
    return next;
  });
  if (!done) throw noClient();
}

/** Стереть всё, что бот знает о клиенте. Вернуть нельзя. */
export async function eraseBotClient(ctx: TenantContext, chat: string) {
  assertBuilderOn(ctx);
  const spec = await shown(ctx);
  await eraseClient(ctx, spec, chat);
}

/** Файл, который прислал клиент: отдаём потоком, номер файла наружу не выходит. */
export async function clientFile(ctx: TenantContext, line: number, mine: string | null = null) {
  assertBuilderOn(ctx);
  const found = await chatFile(ctx, line);
  if (!found) return null;
  await assertClientMine(ctx, found.chat, mine);
  return download(ctx, found.file);
}

/** Фото или файл из клетки таблицы, если клиент прислал его боту. */
export async function cellFile(
  ctx: TenantContext,
  row: number,
  field: string,
  mine: string | null = null,
) {
  const file = await rowFile(ctx, row, field, mine);
  return file ? download(ctx, file) : null;
}

async function download(
  ctx: TenantContext,
  file: string,
): Promise<{ body: ReadableStream<Uint8Array> | null; ext: string } | null> {
  // Instagram и WhatsApp: файл клиента лежит в закрытом хранилище этого магазина.
  const own = clientFiles(file)[0];
  if (own) {
    if (!own.startsWith(`${ctx.tenant.id}/`)) return null;
    const { data, error } = await serviceDb().storage.from("product-files").download(own);
    if (error) return null;
    return { body: data.stream(), ext: own.split(".").pop()! };
  }
  if (!ctx.tenant.telegramTokenEnc) return null;
  const api = await telegram(ctx);
  const info = await api.call<{ file_path?: string }>("getFile", { file_id: file });
  const path = info.result?.file_path;
  if (!info.ok || !path) return null;
  const res = await fetch(api.fileUrl(path), { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) {
    await res.body?.cancel();
    return null;
  }
  const ext = /\.([a-z0-9]{1,8})$/i.exec(path)?.[1]?.toLowerCase() ?? "bin";
  return { body: res.body, ext };
}

/* ── рассылки ───────────────────────────────────────────────────────── */

export async function builderMails(ctx: TenantContext, before?: number) {
  assertBuilderOn(ctx);
  const { mails, more } = await listMails(ctx, before);
  const started = mails.filter((m) => m.status !== "draft" && m.buttons?.length).map((m) => m.id);
  const hits = await mailHits(ctx, started);
  return {
    mails: mails.map((m) => ({
      row: m.row,
      id: m.id,
      status: m.status,
      body: {
        text: m.text,
        media: m.media,
        buttons: m.buttons,
        filter: m.filter,
        at: m.at,
        byClient: m.byClient,
        quiet: m.quiet,
      },
      started: m.started ?? null,
      finished: m.finished ?? null,
      total: m.total,
      sent: m.sent,
      blocked: m.blocked,
      failed: m.failed,
      skipped: m.skipped,
      hits: hits[m.id] ?? 0,
    })),
    more,
  };
}

/** Откуда приходили люди: для отбора получателей. */
export const builderSources = async (ctx: TenantContext) => {
  assertBuilderOn(ctx);
  return sourcesOf(await visits(ctx, null)).flatMap(({ source }) => (source ? [source] : []));
};

export async function audience(ctx: TenantContext, filter: ClientFilter) {
  assertBuilderOn(ctx);
  return countAudience(ctx, filter);
}

export async function saveBotMail(
  ctx: TenantContext,
  id: string | null,
  body: MailBody,
  by: string,
) {
  assertBuilderOn(ctx);
  return (await saveMail(ctx, id, body, by)).id;
}

export async function removeBotMail(ctx: TenantContext, id: string) {
  assertBuilderOn(ctx);
  await removeMail(ctx, id);
}

export async function startBotMail(ctx: TenantContext, id: string) {
  const version = live(ctx);
  await startMail(ctx, id, await loadSpec(ctx, version));
}

export async function cancelBotMail(ctx: TenantContext, id: string) {
  assertBuilderOn(ctx);
  await cancelMail(ctx, id);
}

export async function readyMail(ctx: TenantContext, id: string) {
  const mail = await getMail(ctx, id);
  if (!mail)
    throw new UserError(
      "err.builder.mailGone",
      "Рассылка уже ушла или отменена. Обновите страницу.",
    );
  return mail;
}

/** Проба: рассылка приходит администраторам магазина, которые уже писали боту. */
export async function testBotMail(ctx: TenantContext, id: string) {
  const version = live(ctx);
  const mail = await readyMail(ctx, id);
  const { sendMailTest } = await import("@/channels/telegram/builder/handle.server");
  return sendMailTest(ctx, await telegram(ctx), version, mail);
}

/* ── отчёт ──────────────────────────────────────────────────────────── */

/** Путь клиентов по боту и откуда они пришли. days — новые за столько дней, null — все. */
export async function builderReport(ctx: TenantContext, days: number | null, locale: Locale) {
  assertBuilderOn(ctx);
  const spec = await shown(ctx);
  const since = days ? new Date(Date.now() - days * DAY).toISOString() : null;
  const list = await visits(ctx, since);
  const { people, steps } = spec ? funnelOf(spec, list) : { people: list.length, steps: [] };
  const sources = sourcesOf(list);
  const t = adminT(locale);
  return {
    people,
    buyers: sources.reduce((n, s) => n + s.buyers, 0),
    // Названия берём из того же описания, по которому считали.
    steps: spec
      ? steps.map((x) => ({
          ...x,
          title: stepTitle(t, spec, x.id, locale),
          // Конец разговора — не место, где клиента потеряли.
          final: spec.steps[x.id]?.type === "end",
        }))
      : [],
    sources,
  };
}
