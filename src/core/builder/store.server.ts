import { DROPPED } from "./engine/blocks/rows";
import type { Db } from "@/core/db/client.server";
import { serverFailure } from "@/lib/server-failure";
import type { Lang } from "./spec";
import type { BotStore, Commit, Job } from "./engine";
import { builderDb } from "./db";

type Result<T> = { data: T; error: { message: string } | null };

function ok<T>({ data, error }: Result<T>, what: string): T {
  if (error) throw serverFailure(`Конструктор, ${what}: ${error.message}`);
  return data;
}

/**
 * Хранилище одного бота из конструктора. Ходит ключом арендатора (ctx.db): чужих строк не
 * видит и не запишет, это держит RLS схемы builder, а не фильтры здесь.
 */
export function builderStore(ctx: { db: Db; tenant: { id: string } }): BotStore {
  const db = builderDb(ctx.db);
  const bot = ctx.tenant.id;

  return {
    async getConversation(chatId) {
      const c = ok(
        await db
          .from("conversations")
          .select("lang, waiting, mode, vars, rev")
          .eq("bot_id", bot)
          .eq("chat_id", chatId)
          .maybeSingle(),
        "разговор",
      );
      return c && { ...c, lang: c.lang as Lang, chatId };
    },

    async commit(c: Commit) {
      return (
        ok(
          await db.rpc("commit_event", {
            p_chat: c.conv.chatId,
            p_expected: c.expectedRev,
            p_conv: c.conv,
            p_rows: c.rows,
            p_updates: c.updates,
            p_jobs: c.jobs,
          }),
          "запись события",
        ) === true
      );
    },

    async listRecords(table, { offset, limit }) {
      const rows = ok(
        await db
          .from("records")
          .select("id, data")
          .eq("bot_id", bot)
          .eq("table_key", table)
          .is(`data->${DROPPED}`, null)
          .order("id")
          .range(offset, offset + limit - 1),
        "строки таблицы",
      );
      return (rows ?? []).map((r) => ({ id: String(r.id), row: r.data }));
    },

    async getRecord(table, recordId) {
      if (!/^\d{1,15}$/.test(recordId)) return null;
      const r = ok(
        await db
          .from("records")
          .select("data")
          .eq("bot_id", bot)
          .eq("table_key", table)
          .eq("id", Number(recordId))
          .is(`data->${DROPPED}`, null)
          .maybeSingle(),
        "строка таблицы",
      );
      return r?.data ?? null;
    },

    async findRows(table, id) {
      const rows = ok(
        await db
          .from("records")
          .select("data")
          .eq("bot_id", bot)
          .eq("table_key", table)
          .eq("ref", id.slice(0, 200))
          .is(`data->${DROPPED}`, null)
          .order("id"),
        "поиск строки",
      );
      return (rows ?? []).map((r) => r.data).filter((r) => String(r.id) === id);
    },

    async claim(key, owner) {
      const r = ok(await db.rpc("claim_key", { p_key: key, p_owner: owner }), "занять ключ");
      if (r === "claimed" || r === "mine" || r === "taken") return r;
      throw serverFailure(`Конструктор, занять ключ: неожиданный ответ «${String(r)}»`);
    },

    async release(key, owner) {
      ok(
        await db.from("claims").delete().eq("bot_id", bot).eq("key", key).eq("owner", owner),
        "освободить ключ",
      );
    },

    async claimedKeys(prefix) {
      return new Set(ok(await db.rpc("claimed_keys", { p_prefix: prefix }), "занятые ключи") ?? []);
    },

    async ownerOf(key) {
      const r = ok(
        await db.from("claims").select("owner").eq("bot_id", bot).eq("key", key).maybeSingle(),
        "владелец ключа",
      );
      return r?.owner ?? null;
    },

    async nextSeq(name) {
      const n = Number(ok(await db.rpc("next_seq", { p_name: name }), "счётчик"));
      if (!Number.isInteger(n) || n < 1) throw serverFailure("Конструктор, счётчик: нет номера");
      return n;
    },

    async restoreJob(job: Job) {
      ok(
        await db
          .from("jobs")
          .upsert(
            { bot_id: bot, key: job.key, chat_id: job.chatId, step: job.step, at: job.at },
            { onConflict: "bot_id,key", ignoreDuplicates: true },
          ),
        "вернуть задачу",
      );
    },

    async dueJobs(now, limit, prefix) {
      const q = db.from("jobs").select("key, chat_id, step, at").eq("bot_id", bot).lte("at", now);
      const rows = ok(
        await (
          prefix
            ? q.like("key", `${prefix}%`)
            : q.not("key", "like", "test:%").not("key", "like", "mail:%")
        )
          .order("at")
          .order("key")
          .limit(limit),
        "задачи",
      );
      return (rows ?? []).map((j) => ({
        key: j.key,
        chatId: j.chat_id,
        step: j.step,
        at: new Date(j.at).toISOString(),
      }));
    },

    async takeJob(key, at) {
      const rows = ok(
        await db.from("jobs").delete().eq("bot_id", bot).eq("key", key).eq("at", at).select("key"),
        "взять задачу",
      );
      return (rows ?? []).length > 0;
    },
  };
}
