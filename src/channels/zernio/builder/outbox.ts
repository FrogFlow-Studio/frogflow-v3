import type { Invoice, Outbox, OutMessage } from "@/core/builder/engine";
import type { PayLink } from "@/core/builder/acquirers.server";
import { QR_MEDIA } from "@/core/builder/engine/blocks/ticket";
import { SYSTEM } from "@/core/builder/engine/i18n";
import { money } from "@/core/builder/engine/money";
import type { MetaChannel } from "@/core/builder/chat-id";
import type { Lang } from "@/core/builder/spec";
import type { SendOptions, SendResult, ZernioTransport } from "../api.server";
import {
  classifyZernioFailure,
  isAttachmentRejected,
  type ZernioFailure,
  type ZernioFailureKind,
} from "../errors";
import { sendRetrying429 } from "../rate-limit-retry";
import { bodyOf, render, type Choices } from "./render";

/** Клиент Instagram или WhatsApp: куда ему отвечать. */
export interface MetaDest {
  platform: MetaChannel;
  conversationId: string;
  accountId: string;
}

/** Instagram или WhatsApp не приняли сообщение. text — что не дошло, для записки продавцу. */
export class MetaSendError extends Error {
  readonly kind: ZernioFailureKind;
  constructor(
    readonly chat: string,
    readonly text: string,
    readonly failure: ZernioFailure | undefined,
    error: string,
  ) {
    super(error);
    this.kind = classifyZernioFailure(failure);
  }
}

const ATTACHMENT = {
  photo: "image",
  animation: "image",
  video: "video",
  video_note: "video",
  voice: "audio",
  audio: "audio",
  document: "file",
} as const;

type File = { kind: keyof typeof ATTACHMENT; url: string; name?: string; text?: string };

/**
 * Ответы движка клиенту Instagram или WhatsApp через Zernio. Правок, закрепления и удаления
 * там нет: вместо правки уходит новое сообщение. Повторов вслепую нет, ждём только лимит 429.
 */
export function metaOutbox(opts: {
  dest: (chat: string) => Promise<MetaDest | null>;
  send: ZernioTransport["send"];
  /** Ссылка, по которой Meta скачает файл; null — файла нет. */
  fileLink: (url: string) => Promise<string | null>;
  qrLink: (text: string) => string;
  lang: (chat: string) => Promise<Lang>;
  payLinks: (inv: Invoice) => Promise<PayLink[]>;
  payWay: (provider: PayLink["provider"], lang: Lang) => string;
  /** Адрес бота в Telegram: туда отправляем за тем, чего здесь нет. */
  botUsername?: string;
  /** Что клиенту предложено последним: набранный номер или вариант найдёт свою кнопку. */
  remember: (chat: string, choices: Choices | null) => void;
}): Pick<Outbox, "send" | "sendInvoice"> {
  const seen = new Map<string, number>();

  async function post(chat: string, to: MetaDest, text: string, o: SendOptions) {
    // Одинаковый текст дважды за событие — это два сообщения, а не повтор одного.
    const same = `${chat}|${text}|${o.attachmentUrl ? "file" : ""}`;
    const n = (seen.get(same) ?? 0) + 1;
    seen.set(same, n);
    return sendRetrying429<SendResult>((retry = "") =>
      opts.send(to.conversationId, to.accountId, text, {
        platform: to.platform,
        ...o,
        idempotencyScope: `builder:${n}${retry}`,
      }),
    );
  }

  async function text(chat: string, to: MetaDest, value: string, o: SendOptions, whole: string) {
    const r = await post(chat, to, value, o);
    if (!r.ok) throw new MetaSendError(chat, whole, r.failure, r.error ?? "не отправлено");
  }

  /** Файл. Не приняли сам файл — ссылка на него текстом: клиент не останется ни с чем. */
  async function file(chat: string, to: MetaDest, f: File, whole: string): Promise<void> {
    const url = f.url.startsWith(QR_MEDIA)
      ? opts.qrLink(f.url.slice(QR_MEDIA.length))
      : await opts.fileLink(f.url);
    if (!url) return;
    const r = await post(chat, to, "", {
      attachmentUrl: url,
      attachmentType: ATTACHMENT[f.kind],
      ...(f.name ? { attachmentName: f.name } : {}),
    });
    if (r.ok) return void (f.text && (await text(chat, to, f.text, {}, whole)));
    if (isAttachmentRejected(r.failure))
      return text(chat, to, [f.text, url].filter(Boolean).join("\n"), {}, whole);
    throw new MetaSendError(chat, whole, r.failure, r.error ?? "не отправлено");
  }

  async function destOf(chat: string, whole: string): Promise<MetaDest> {
    const to = await opts.dest(chat);
    if (!to)
      throw new MetaSendError(chat, whole, { status: 404 }, "переписка с клиентом не найдена");
    return to;
  }

  async function send(msg: OutMessage): Promise<{ pollId?: string }> {
    const chat = msg.chatId;
    const whole = bodyOf(msg);
    const to = await destOf(chat, whole);
    const files: File[] = [...(msg.album ?? []), ...(msg.media ? [msg.media] : [])];
    for (const f of files) await file(chat, to, f, whole);

    const lang = await opts.lang(chat);
    const pollId = msg.poll && `m${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
    const words = { choose: SYSTEM.chooseList[lang], write: SYSTEM.writeOne[lang] };
    const { pieces, choices } = render(msg, to.platform, words, pollId);
    for (const p of pieces) await text(chat, to, p.text, p.opts, whole);
    opts.remember(chat, choices);
    return pollId ? { pollId } : {};
  }

  async function sendInvoice(inv: Invoice): Promise<void> {
    const lang = inv.lang ?? "ru";
    const say = (value: string) => send({ chatId: inv.chatId, text: value });
    // Звёзды есть только в Telegram: зовём туда, счёт здесь оплатить нечем.
    if (inv.currency === "XTR" && opts.botUsername)
      return void (await say(
        SYSTEM.onlyTelegram[lang].replace("{link}", `https://t.me/${opts.botUsername}`),
      ));
    let links: PayLink[];
    try {
      if (inv.currency === "XTR") throw new Error("Звёзды вне Telegram");
      links = await opts.payLinks(inv);
    } catch (e) {
      await say(SYSTEM.payFailed[lang]);
      throw e;
    }
    const pay = SYSTEM.payButton[lang].replace("{sum}", money(inv.amount, inv.currency));
    await send({
      chatId: inv.chatId,
      text:
        inv.description && inv.description !== inv.title
          ? `${inv.title}\n${inv.description}`
          : inv.title,
      buttons: links.map(({ provider, url }) => ({
        text: links.length > 1 ? `${pay} ${opts.payWay(provider, lang)}` : pay,
        url,
      })),
    });
  }

  return { send, sendInvoice };
}
