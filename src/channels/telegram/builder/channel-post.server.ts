import { createHash } from "node:crypto";
import { channelPost, type PostIssue } from "@/core/builder/channel-post";
import { loadSpec } from "@/core/builder/live.server";
import type { Mail } from "@/core/builder/mail";
import { builderStore } from "@/core/builder/store.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { reportError } from "@/lib/errors";
import type { TelegramApi } from "../api";
import { rejectedForSure } from "../api";
import { plainOutbox } from "./handle.server";
import { TelegramSendError } from "./outbox";

export type PostResult =
  | { ok: true; url: string | null }
  /** again — это уже опубликовано; rights — бот не админ канала; unknown — могло дойти. */
  | { ok: false; reason: PostIssue | "again" | "rights" | "unknown" };

/** Опубликовать в канале. Одна и та же запись уходит в канал один раз, сколько ни нажимай. */
export async function postToChannel(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  mail: Mail,
  channel: string,
): Promise<PostResult> {
  const bot = ctx.tenant.settings.telegram?.username?.replace(/^@/, "");
  const made = channelPost(await loadSpec(ctx, version), mail, bot);
  if (!made.ok) return { ok: false, reason: made.issue };
  const { text, marks, buttons } = made.post;
  const what = createHash("sha256")
    .update(JSON.stringify([text, marks, buttons, mail.media?.url ?? null]))
    .digest("hex")
    .slice(0, 24);
  const store = builderStore(ctx);
  const key = `post:${mail.id}:${channel.toLowerCase()}:${what}`;
  if ((await store.claim(key, "panel")) !== "claimed") return { ok: false, reason: "again" };
  try {
    const outbox = await plainOutbox(ctx, api, version);
    const sent = await outbox.send({
      chatId: channel,
      text,
      ...(marks.length ? { marks } : {}),
      ...(mail.media
        ? {
            media: {
              kind: mail.media.kind,
              url: mail.media.url,
              ...(mail.media.name ? { name: mail.media.name } : {}),
            },
          }
        : {}),
      ...(buttons.length ? { buttons } : {}),
    });
    const id = sent?.ids?.[0];
    if (!id) return { ok: true, url: null };
    const path = channel.startsWith("@") ? channel.slice(1) : `c/${channel.slice(4)}`;
    return { ok: true, url: `https://t.me/${path}/${id}` };
  } catch (e) {
    if (e instanceof TelegramSendError && rejectedForSure(e.result)) {
      // Точно не опубликовано: владелец даст права и нажмёт ещё раз.
      await store.release(key, "panel");
      return { ok: false, reason: "rights" };
    }
    await reportError(e, { where: "builder.channelPost", botId: ctx.tenant.id });
    return { ok: false, reason: "unknown" };
  }
}
