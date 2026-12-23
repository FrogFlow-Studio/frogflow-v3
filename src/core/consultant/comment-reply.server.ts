import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Locale } from "@/core/i18n/locale";
import { getSettings } from "@/core/settings/settings";
import { findStoryTagFor, listStoryTags } from "./story-tags";
import { recordUnknownStory } from "./unknown-stories";
import {
  asksNotPrice,
  commentNote,
  commentReplyOn,
  COMMENT_REPLY_KEY,
  pickCommentAnswer,
} from "./comment-reply";
import type { CommentAnswer } from "./comment-reply";
import type { ConsultantResult } from "./engine.server";

/** Включён ли ответ консультанта на комментарии у клиента (выбор продавца или BOVI по умолчанию). */
export async function commentReplyEnabled(ctx: TenantContext): Promise<boolean> {
  const raw = (await getSettings(ctx, [COMMENT_REPLY_KEY]))[COMMENT_REPLY_KEY];
  return commentReplyOn(raw, ctx.tenant.id);
}

export type CommentConsultantResult = CommentAnswer & {
  /** Что ответила модель, когда ушло дежурное приглашение: в журнал, для разбора. */
  draft?: string;
  usd: number;
  model: string | null;
  tools: string[];
};

/**
 * Текст единственного личного ответа на комментарий. Консультант (бюджет,
 * ИИ-баланс, лимит частоты, сверка цен с прайсом — всё в runConsultant)
 * отвечает без истории: публикация передаётся как сторис — по отметке
 * продавца (id публикации) или по подписи.
 */
export async function consultantCommentAnswer(
  ctx: TenantContext,
  p: {
    text: string;
    /** Кто написал — для счёта спросивших в «Обзоре». */
    who?: string;
    caption: string | null;
    postId: string;
    /** Ссылка на публикацию: по ней находится тег, сохранённый по ссылке на рилс. */
    permalink?: string | null;
    locale: Locale;
  },
  run?: (
    text: string,
    story: { storyId: string; caption: string | null; permalink?: string | null },
  ) => Promise<ConsultantResult | null>,
): Promise<CommentConsultantResult> {
  const call =
    run ??
    (async (
      text: string,
      story: { storyId: string; caption: string | null; permalink?: string | null },
    ) => {
      const { runConsultant } = await import("./engine.server");
      return runConsultant(ctx, null, text, {
        platform: "instagram",
        story: {
          storyId: story.storyId,
          mediaUrl: null,
          caption: story.caption,
          permalink: story.permalink ?? null,
        },
      });
    });
  let r: ConsultantResult | null = null;
  try {
    r = await call(`${commentNote()}\n\n${p.text}`, {
      storyId: p.postId,
      caption: p.caption,
      permalink: p.permalink ?? null,
    });
  } catch (e) {
    console.error(`[consultant:${ctx.tenant.id}] ответ на комментарий не составлен`, e);
  }
  const answer = pickCommentAnswer(
    r
      ? {
          comment: p.text,
          reply: r.reply,
          handoff: Boolean(r.handoff),
          attachments: r.attachments?.length ?? 0,
          failed: Boolean(r.skipped),
        }
      : null,
    p.locale,
  );
  // Цену спросили, а бот её не нашёл — продавцу подсказка отметить публикацию.
  // Записываем здесь, а не в ходе модели: там текст — с пометкой для неё.
  if (
    r &&
    !r.skipped &&
    !r.handoff &&
    answer.kind === "neutral" &&
    p.who &&
    !asksNotPrice(p.text)
  ) {
    const story = { storyId: p.postId, mediaUrl: null, permalink: p.permalink ?? null };
    const tagged = await listStoryTags(ctx).then(
      (tags) => Boolean(findStoryTagFor(tags, story)),
      () => true,
    );
    if (!tagged)
      await recordUnknownStory(ctx, {
        id: p.postId,
        url: p.permalink ?? null,
        who: p.who,
        text: p.text,
        at: new Date(),
      });
  }
  return {
    ...answer,
    ...(answer.kind === "neutral" && r ? { draft: r.reply } : {}),
    usd: r?.usage.usd ?? 0,
    model: r?.model ?? null,
    tools: r?.tools ?? [],
  };
}
