import type { TenantContext } from "@/core/tenant/resolve.server";
import { blockedAmong } from "@/core/customers/customers";
import { logChat, markGone } from "@/core/builder/clients.server";
import type { Engine } from "@/core/builder/engine";
import type { OutButton, Outbox, OutMessage } from "@/core/builder/engine";
import { utcOffset } from "@/core/builder/engine/clock";
import { GONE, OFF } from "@/core/builder/engine/engine";
import { SYSTEM } from "@/core/builder/engine/i18n";
import type { BotStore, Conversation, Job } from "@/core/builder/engine";
import {
  afterQuiet,
  clientOffset,
  mailButton,
  mailJobPrefix,
  type Mail,
} from "@/core/builder/mail";
import { activeMails, countMail, fillMail, getMail } from "@/core/builder/mail.server";
import { reportError } from "@/lib/errors";
import { rejectedForSure } from "../api";
import { lineOf } from "./chat-log";
import { TelegramSendError } from "./outbox";

/** Сообщений в секунду: предел Telegram 30 на бота, запас оставлен живым разговорам. */
const PER_SECOND = 20;
const BATCH = 5;

export interface MailRun {
  engine: Engine;
  outbox: Outbox;
  store: BotStore;
  until: number;
  sleep?: (ms: number) => Promise<unknown>;
}

/** Сообщение рассылки для одного клиента. */
export function mailMessage(
  engine: Engine,
  mail: Mail,
  conv: Pick<Conversation, "chatId" | "lang" | "vars">,
): OutMessage {
  const buttons: OutButton[] = (mail.buttons ?? []).map((b, i) => ({
    text: engine.compose(conv, b.text).text,
    ...(b.url ? { url: b.url } : { data: mailButton(mail.id, i) }),
  }));
  buttons.push({ text: SYSTEM.unsubscribe[conv.lang], data: mailButton(mail.id, "off") });
  return {
    chatId: conv.chatId,
    ...engine.compose(conv, mail.text),
    ...(mail.media
      ? {
          media: {
            kind: mail.media.kind,
            url: mail.media.url,
            ...(mail.media.name ? { name: mail.media.name } : {}),
          },
        }
      : {}),
    buttons,
  };
}

type Result = "sent" | "blocked" | "failed" | "skipped" | "unknown" | "later" | "stop";

/** Рассылки одного бота: собрать получателей и отправить, сколько успеем (минутный крон). */
export async function runMails(ctx: TenantContext, run: MailRun): Promise<{ sent: number }> {
  let sent = 0;
  for (const mail of await activeMails(ctx)) {
    if (Date.now() > run.until) break;
    try {
      const ready = mail.status === "sending" ? mail : await fillMail(ctx, mail, run.until);
      if (ready) sent += await sendMail(ctx, ready, run);
    } catch (e) {
      // Одна сломанная рассылка не держит остальные.
      await reportError(e, {
        where: "builder.mail",
        botId: ctx.tenant.id,
        extra: { mail: mail.id },
      });
    }
  }
  return { sent };
}

async function sendMail(ctx: TenantContext, mail: Mail, run: MailRun): Promise<number> {
  const sleep = run.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  const totals = { sent: 0, blocked: 0, failed: 0, skipped: 0 };
  try {
    while (Date.now() < run.until) {
      const jobs = await run.store.dueJobs(
        new Date().toISOString(),
        BATCH * 10,
        mailJobPrefix(mail.id),
      );
      if (!jobs.length) break;
      // Остановили из админки: очередь уже чистят, новых не берём.
      if ((await getMail(ctx, mail.id))?.status !== "sending") break;
      const blocked = await blockedAmong(
        ctx,
        jobs.map((j) => Number(j.chatId)),
      );
      let stop = false;
      for (let i = 0; i < jobs.length && !stop && Date.now() < run.until; i += BATCH) {
        const from = Date.now();
        const results = await Promise.all(
          jobs
            .slice(i, i + BATCH)
            .map((j) => one(ctx, mail, j, run, blocked.has(Number(j.chatId)))),
        );
        for (const r of results) {
          if (r === "stop") stop = true;
          else if (r !== "later" && r !== "unknown") totals[r]++;
        }
        await sleep(Math.max(0, (BATCH * 1000) / PER_SECOND - (Date.now() - from)));
      }
      if (stop) break;
    }
  } finally {
    await countMail(ctx, mail.id, totals);
  }
  return totals.sent;
}

async function one(
  ctx: TenantContext,
  mail: Mail,
  job: Job,
  run: MailRun,
  blocked: boolean,
): Promise<Result> {
  // Задачу берёт только один: два крона одному клиенту дважды не напишут.
  if (!(await run.store.takeJob(job.key, job.at))) return "later";
  let conv: Conversation | null;
  try {
    conv = await run.store.getConversation(job.chatId);
  } catch (e) {
    await run.store.restoreJob(job);
    await reportError(e, { where: "builder.mail.client", botId: ctx.tenant.id });
    return "stop";
  }
  if (!conv || blocked || conv.vars[OFF] || conv.vars[GONE]) return "skipped";
  // Крон мог задержаться до тихих часов: тогда утром.
  const now = new Date();
  const at = afterQuiet(now, mail.quiet, clientOffset(conv.vars, utcOffset(ctx.timezone)));
  if (at > now) {
    await run.store.restoreJob({ ...job, at: at.toISOString() });
    return "later";
  }
  const msg = mailMessage(run.engine, mail, conv);
  try {
    await run.outbox.send(msg);
  } catch (e) {
    const r = e instanceof TelegramSendError ? e.result : null;
    if (r?.error_code === 403) {
      await markGone(ctx, job.chatId);
      return "blocked";
    }
    if (r?.error_code === 429) {
      // Не принято точно: Telegram просит подождать, вернёмся через минуту.
      await run.store.restoreJob(job);
      return "stop";
    }
    if (r && rejectedForSure(r)) return "failed";
    // Обрыв или тайм-аут: могло дойти. Второй раз не шлём и дошедшим не считаем.
    await reportError(e, { where: "builder.mail.send", botId: ctx.tenant.id });
    return "unknown";
  }
  await logChat(ctx, job.chatId, [lineOf(msg, "mail")]).catch((e: unknown) =>
    reportError(e, { where: "builder.chatLog", botId: ctx.tenant.id }),
  );
  return "sent";
}
