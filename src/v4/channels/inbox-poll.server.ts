import type { ZernioConversation } from "@/channels/zernio/api.server";
import { keyRateLimitSec } from "@/channels/zernio/errors";
import {
  MAX_AGE_MS,
  missedIncoming,
  pollEventId,
  zernioMessageKeys,
} from "@/channels/zernio/inbox-poll";
import { pollAccounts, pollPayload } from "@/channels/zernio/inbox-poll.server";
import type { ZernioInboxMessage } from "@/channels/zernio/inbox-types";
import type { ZernioPlatform } from "@/channels/zernio/platform";
import type { Tenant } from "@/core/tenant/types";
import type { V4Db } from "../core/db";
import { enqueueZernio } from "./zernio-queue";

/**
 * Добор входящих Instagram/WhatsApp, которые не донёс вебхук, для магазинов v4
 * (разбор 5.9; v3 делает это кроном inbox-poll только для v2).
 *
 * Крон раз в минуту смотрит свежие диалоги ящика Zernio, и последнее входящее без
 * ответа (то же решение, что у v3: missedIncoming — 90 с на вебхук, не старше
 * 15 минут, после исходящего — уже отвечено) ставит в ту же очередь zernio_in, что
 * и вебхук. Ключ задачи — id сообщения (zernioEventKey): поздний вебхук того же
 * сообщения задачу не задвоит, ход магазина будет один. Ход делает крон «jobs».
 *
 * Границы: диалогов на аккаунт за запуск — MAX_CONVERSATIONS, у чтений Zernio —
 * тайм-аут (api.server), у магазина — срок; 429 Zernio (лимит на весь ключ)
 * останавливает опрос всех магазинов в этот запуск.
 */
export const MAX_CONVERSATIONS = 10;

export type V4InboxDeps = {
  listConversations: (accountId: string, platform: ZernioPlatform) => Promise<ZernioConversation[]>;
  tail: (accountId: string, conversationId: string) => Promise<ZernioInboxMessage[]>;
};

export type V4InboxResult = {
  accounts: number;
  conversations: number;
  checked: number;
  queued: number;
  skipped: Record<string, number>;
  over_cap: number;
  deferred: number;
  errors: string[];
};

class RateLimited extends Error {
  constructor(readonly sec: number) {
    super("zernio rate limit");
  }
}

async function pollShop(
  db: V4Db,
  t: Tenant,
  deps: V4InboxDeps,
  now: number,
  deadline: number,
): Promise<V4InboxResult | { skipped: string }> {
  if (t.status !== "active") return { skipped: "tenant not active" };
  const accounts = pollAccounts(t);
  if (!accounts.length) return { skipped: "no accounts" };
  const res: V4InboxResult = {
    accounts: accounts.length,
    conversations: 0,
    checked: 0,
    queued: 0,
    skipped: {},
    over_cap: 0,
    deferred: 0,
    errors: [],
  };
  const skip = (why: string) => (res.skipped[why] = (res.skipped[why] ?? 0) + 1);
  const guard = async <T>(fn: () => Promise<T>, where: string): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      const limited = keyRateLimitSec(e);
      if (limited !== null) throw new RateLimited(limited);
      res.errors.push(`${where}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      return null;
    }
  };
  for (const account of accounts) {
    if (Date.now() > deadline) {
      res.deferred++;
      continue;
    }
    const list = await guard(
      () => deps.listConversations(account.id, account.platform),
      `диалоги ${account.platform}`,
    );
    if (!list) continue;
    const fresh = list.filter((c) => {
      const at = Date.parse(c.updatedTime ?? "");
      return !Number.isFinite(at) || now - at <= MAX_AGE_MS;
    });
    res.conversations += fresh.length;
    res.over_cap += Math.max(0, fresh.length - MAX_CONVERSATIONS);
    for (const convo of fresh.slice(0, MAX_CONVERSATIONS)) {
      if (Date.now() > deadline) {
        res.deferred++;
        continue;
      }
      const messages = await guard(() => deps.tail(account.id, convo.id), `переписка ${convo.id}`);
      if (!messages) continue;
      res.checked++;
      // Пауза бота и «продавец ответил руками» — забота хода магазина (он молчит сам).
      const verdict = missedIncoming(messages, { paused: false }, now);
      if (!verdict.answer) {
        skip(verdict.why);
        continue;
      }
      const [key] = zernioMessageKeys(verdict.message);
      if (!key) {
        skip("no_id");
        continue;
      }
      const senderId = verdict.message.sender?.id || convo.participantId || null;
      if (!senderId) {
        skip("no_sender");
        continue;
      }
      const payload = pollPayload({
        eventId: pollEventId(t.id, key),
        account,
        convo,
        msg: verdict.message,
        senderId,
      });
      const fresh = await enqueueZernio(db, t.id, payload);
      if (fresh) res.queued++;
      else skip("already_queued");
    }
  }
  return res;
}

/**
 * Крон v4 «inbox»: магазины v4 по очереди, общий срок. Сбой одного магазина — в его
 * строку итога, остальные идут дальше; 429 — остальных в этот запуск не трогаем.
 */
export async function pollV4Inbox(
  db: V4Db,
  tenants: readonly Tenant[],
  deps: V4InboxDeps,
  opts: { deadline: number; now?: number; perShopMs?: number },
): Promise<Record<string, V4InboxResult | { skipped: string } | { error: string }>> {
  const out: Record<string, V4InboxResult | { skipped: string } | { error: string }> = {};
  let limited: number | null = null;
  for (const t of tenants) {
    if (limited !== null) {
      out[t.id] = { skipped: `zernio rate limit, ${limited} s` };
      continue;
    }
    if (Date.now() >= opts.deadline) {
      out[t.id] = { skipped: "budget" };
      continue;
    }
    try {
      out[t.id] = await pollShop(
        db,
        t,
        deps,
        opts.now ?? Date.now(),
        Math.min(opts.deadline, Date.now() + (opts.perShopMs ?? 20_000)),
      );
    } catch (e) {
      if (e instanceof RateLimited) {
        limited = e.sec;
        out[t.id] = { skipped: `zernio rate limit, ${e.sec} s` };
        continue;
      }
      out[t.id] = { error: e instanceof Error ? e.message : String(e) };
    }
  }
  return out;
}
