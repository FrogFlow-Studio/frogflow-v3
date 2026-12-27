import type { OutButton, OutMessage } from "@/core/builder/engine";
import type { MetaChannel } from "@/core/builder/chat-id";
import { clipRowTitle, WA_LIST_MAX_ROWS, whatsappList } from "../flow/whatsapp-list";
import type { DmButton, SendOptions } from "../api.server";

/**
 * Как ответ движка выглядит в Instagram и WhatsApp. Там на сообщение приходится до трёх коротких
 * кнопок (у WhatsApp ещё список до десяти строк), всё остальное — варианты под номерами: клиент
 * пишет номер или сам вариант.
 */

/** Чем ответить: d — данные кнопки, без них вариант равен набранному тексту. */
export type Choice = { t: string; d?: string };
/** Последние предложенные варианты. n — они были под номерами. */
export type Choices = { list: Choice[]; n: boolean };

export type Piece = { text: string; opts: Pick<SendOptions, "buttons" | "interactive"> };

/** Метка наших кнопок: старые кнопки магазина в той же переписке боту не принадлежат. */
export const PRESS = "BOT:";
const SAY = "SAY:";

const TITLE_MAX = 20;
const LIMIT = { instagram: 950, whatsapp: 4000 } as const;
/** Сколько текста помещается вместе с кнопками. */
const WITH_BUTTONS = { instagram: 640, whatsapp: 1000 } as const;

export const payloadOf = (c: Choice) => (c.d === undefined ? `${SAY}${c.t}` : `${PRESS}${c.d}`);

export function choiceOf(payload: string): Choice | null {
  if (payload.startsWith(PRESS)) return { t: "", d: payload.slice(PRESS.length) };
  return payload.startsWith(SAY) ? { t: payload.slice(SAY.length) } : null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Набранный ответ на показанные варианты: сам вариант или его номер. */
export function pickChoice(text: string, shown: Choices | null): Choice | null {
  if (!shown) return null;
  const exact = shown.list.find((c) => same(c.t, text));
  if (exact) return exact;
  const n = shown.n ? /^\s*(\d{1,2})\s*[.)]?\s*$/.exec(text)?.[1] : undefined;
  return (n && shown.list[Number(n) - 1]) || null;
}

/** Делит текст по строкам, а слишком длинную строку режет по пределу. */
function split(text: string, limit: number): string[] {
  const parts: string[] = [];
  let cur = "";
  for (const line of text.split("\n")) {
    if (cur && cur.length + 1 + line.length > limit) {
      parts.push(cur);
      cur = "";
    }
    let rest = line;
    while (rest.length > limit) {
      parts.push(rest.slice(0, limit));
      rest = rest.slice(limit);
    }
    cur = cur ? `${cur}\n${rest}` : rest;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

function choicesOf(msg: OutMessage, pollId?: string): Choice[] {
  if (msg.poll) return msg.poll.options.map((t, i) => ({ t, d: `poll:${pollId}:${i}` }));
  const pressed = (msg.buttons ?? []).flatMap((b) =>
    // Заголовки и пустые клетки календаря ничего не делают.
    b.data && b.data !== "noop" && !b.url && !b.app && !b.copy ? [{ t: b.text, d: b.data }] : [],
  );
  if (pressed.length) return pressed;
  const typed = msg.request?.more ?? msg.menu?.rows.flat() ?? [];
  return typed.map((t) => ({ t }));
}

const linkLine = (b: OutButton) =>
  b.url ? `${b.text}: ${b.url}` : b.copy ? `${b.text}: ${b.copy}` : null;

export function bodyOf(msg: OutMessage): string {
  const { place, contact } = msg;
  return [
    msg.text,
    msg.mono,
    msg.after,
    place && [place.title, place.address].filter(Boolean).join("\n"),
    place && `https://maps.google.com/?q=${place.lat},${place.lng}`,
    contact && `${contact.name}\n${contact.phone}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Текст и кнопки одного сообщения. Файлы уходят отдельно, до них. */
export function render(
  msg: OutMessage,
  platform: MetaChannel,
  words: { choose: string; write: string },
  pollId?: string,
): { pieces: Piece[]; choices: Choices | null } {
  const list = choicesOf(msg, pollId);
  const links = (msg.buttons ?? []).filter((b) => b.url || b.copy);
  const body = bodyOf(msg);
  const native = list.length <= 3 && list.every((c) => c.t.length <= TITLE_MAX);
  // WhatsApp кнопку со ссылкой в переписке не показывает, Instagram показывает.
  const asButtons =
    platform === "instagram" &&
    native &&
    links.length > 0 &&
    list.length + links.length <= 3 &&
    links.every((b) => b.url && b.text.length <= TITLE_MAX);
  const lines = asButtons ? [] : links.map(linkLine);
  let text = [body, ...lines].filter(Boolean).join("\n\n");

  const buttons: DmButton[] = [
    ...(asButtons ? links.map((b) => ({ type: "url" as const, title: b.text, url: b.url! })) : []),
    ...(native
      ? list.map((c) => ({ type: "postback" as const, title: c.t, payload: payloadOf(c) }))
      : []),
  ];
  let choices: Choices | null = list.length ? { list, n: false } : null;
  const rows = platform === "whatsapp" && !native && list.length <= WA_LIST_MAX_ROWS;

  if (list.length && !native && !rows) {
    // Дни месяца и оценки сами числа: второй номер рядом с ними только запутал бы.
    const numbers = list.some((c) => /^\W*\d+\W*$/.test(c.t));
    const shown = numbers
      ? `${words.write}: ${list.map((c) => c.t).join(", ")}`
      : list.map((c, i) => `${i + 1}. ${c.t}`).join("\n");
    text = text ? `${text}\n\n${shown}` : shown;
    choices = { list, n: !numbers };
  }
  if (!buttons.length && !rows)
    return { pieces: split(text, LIMIT[platform]).map((t) => ({ text: t, opts: {} })), choices };

  // Кнопки держатся за последнюю часть текста, а у неё предел меньше.
  const parts = split(text, WITH_BUTTONS[platform]);
  const last = parts.pop() ?? "👇";
  const opts = rows
    ? {
        interactive: whatsappList({
          body: last,
          buttonLabel: words.choose,
          sections: [
            {
              title: words.choose,
              rows: list.map((c) => ({
                id: payloadOf(c),
                title: c.t,
                ...(clipRowTitle(c.t) === c.t ? {} : { description: c.t }),
              })),
            },
          ],
        }),
      }
    : { buttons };
  return { pieces: [...parts.map((t) => ({ text: t, opts: {} })), { text: last, opts }], choices };
}
