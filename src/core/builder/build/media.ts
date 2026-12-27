import type { BotSpec, Lang, LocalText, Media, Step } from "../spec";
import { parseUpload } from "../spec/files";
import { parseMarkup } from "../spec/markup";
import { freeId } from "./edit";
import { starter } from "./starter";

/** Файлы, альбом, карточки и точка на карте: правки руками. Чистые функции, null — так нельзя. */

type Message = Extract<Step, { type: "message" }>;
type Cards = Extract<Step, { type: "cards" }>;
export type AlbumItem = NonNullable<Message["album"]>[number];
export type CardItem = NonNullable<Cards["items"]>[number];

const put = (spec: BotSpec, id: string, step: Step): BotSpec => ({
  ...spec,
  steps: { ...spec.steps, [id]: step },
});

/** Ссылка на файл, которую возьмёт Telegram: https или загруженное в панели. */
export const goodFileUrl = (url: string): boolean =>
  (/^https:\/\/\S+$/.test(url) && URL.canParse(url)) || parseUpload(url) !== null;

const same = <T>(list: T[], from: number, to: number): T[] | null => {
  if (!(from in list) || !(to in list) || from === to) return null;
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
};

/** Файл сообщения. Он и альбом вместе не бывают. */
export function setMedia(spec: BotSpec, id: string, media: Media | null): BotSpec | null {
  const step = spec.steps[id];
  if (step?.type !== "message") return null;
  if (media && !goodFileUrl(media.url)) return null;
  const { media: _, album: __, ...bare } = step;
  return put(spec, id, media ? { ...bare, media } : bare);
}

/** Альбом: 2–10 фото и видео. Остался один кадр — это просто фото к сообщению. */
export function setAlbum(spec: BotSpec, id: string, items: AlbumItem[]): BotSpec | null {
  const step = spec.steps[id];
  if (step?.type !== "message" || items.length > 10) return null;
  if (items.some((m) => !goodFileUrl(m.url))) return null;
  const { media: _, album: __, ...bare } = step;
  const [one] = items;
  if (!one) return put(spec, id, bare);
  if (items.length === 1)
    return put(spec, id, { ...bare, media: { kind: one.kind, url: one.url } });
  return put(spec, id, { ...bare, album: items });
}

export const albumOf = (step: Message): AlbumItem[] =>
  step.album ??
  (step.media && (step.media.kind === "photo" || step.media.kind === "video")
    ? [{ kind: step.media.kind, url: step.media.url }]
    : []);

export function moveAlbum(spec: BotSpec, id: string, from: number, to: number): BotSpec | null {
  const step = spec.steps[id];
  const items = step?.type === "message" && step.album ? same(step.album, from, to) : null;
  return items && setAlbum(spec, id, items);
}

const emptyText = (v: LocalText) => Object.values(v).every((x) => !x?.trim());

export function setCaption(
  spec: BotSpec,
  id: string,
  index: number,
  lang: Lang,
  value: string,
): BotSpec | null {
  const step = spec.steps[id];
  if (step?.type !== "message" || !step.album?.[index]) return null;
  const album = step.album.map((m, i) => {
    if (i !== index) return m;
    const { caption: old, ...bare } = m;
    // Подпись есть на всех языках или её нет совсем: иначе часть клиентов увидит пустоту.
    const all = Object.fromEntries(
      spec.bot.languages.map((l) => [l, old?.[l] ?? (l === lang ? "" : value)]),
    );
    const caption = { ...all, [lang]: value };
    return emptyText(caption) ? bare : { ...bare, caption };
  });
  return put(spec, id, { ...step, album });
}

const cards = (spec: BotSpec, id: string): Cards | null => {
  const step = spec.steps[id];
  return step?.type === "cards" ? step : null;
};

export function addCard(spec: BotSpec, id: string): BotSpec | null {
  const step = cards(spec, id);
  if (!step?.items || step.items.length >= 30) return null;
  const value = freeId(Object.fromEntries(step.items.map((c) => [c.value, true])), "card");
  return put(spec, id, {
    ...step,
    items: [...step.items, { value, text: starter(spec, "message") }],
  });
}

export function setCard(
  spec: BotSpec,
  id: string,
  index: number,
  change: { lang: Lang; text: string } | { photo: string | null },
): BotSpec | null {
  const step = cards(spec, id);
  if (!step?.items?.[index]) return null;
  if ("photo" in change && change.photo && !goodFileUrl(change.photo)) return null;
  const items = step.items.map((c, i): CardItem => {
    if (i !== index) return c;
    if ("text" in change) return { ...c, text: { ...c.text, [change.lang]: change.text } };
    const { photo: _, ...bare } = c;
    return change.photo ? { ...bare, photo: change.photo } : bare;
  });
  return put(spec, id, { ...step, items });
}

export function removeCard(spec: BotSpec, id: string, index: number): BotSpec | null {
  const step = cards(spec, id);
  if (!step?.items?.[index] || step.items.length < 2) return null;
  return put(spec, id, { ...step, items: step.items.filter((_, i) => i !== index) });
}

export function moveCard(spec: BotSpec, id: string, from: number, to: number): BotSpec | null {
  const step = cards(spec, id);
  const items = step?.items ? same(step.items, from, to) : null;
  return step && items && put(spec, id, { ...step, items });
}

/**
 * Координаты из того, что вставил владелец: «43.238, 76.889» или ссылка Google, 2ГИС, Яндекс.
 * 2ГИС и Яндекс пишут сперва долготу. Короткую ссылку без координат не разобрать: null.
 */
export function parsePlace(raw: string): { lat: number; lng: number } | null {
  let s = raw.trim();
  try {
    s = decodeURIComponent(s);
  } catch {
    // Битое кодирование: ищем координаты в том, что есть.
  }
  const N = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
  const pair = (re: RegExp, lngFirst = false) => {
    const m = re.exec(s);
    if (!m) return null;
    const [a, b] = [Number(m[1]), Number(m[2])];
    const [lat, lng] = lngFirst ? [b, a] : [a, b];
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  };
  if (!/^https?:/i.test(s)) return pair(new RegExp(`^${N}[,;\\s]\\s*${N}$`));
  if (/2gis|yandex/i.test(s)) {
    return (
      pair(new RegExp(`[?&](?:m|pt|ll|whatshere\\[point\\])=${N},${N}`), true) ??
      pair(new RegExp(`/geo/(?:\\d+/)?${N},${N}`), true)
    );
  }
  return (
    pair(new RegExp(`!3d${N}!4d${N}`)) ??
    pair(new RegExp(`[?&](?:q|query|ll|destination)=${N},${N}`)) ??
    pair(new RegExp(`@${N},${N}`))
  );
}

export function setPlace(spec: BotSpec, id: string, raw: string): BotSpec | null {
  const step = spec.steps[id];
  const at = parsePlace(raw);
  return step?.type === "place" && at ? put(spec, id, { ...step, ...at }) : null;
}

/** Название и адрес места: Telegram берёт их только вместе. */
export function setPlaceName(
  spec: BotSpec,
  id: string,
  change: { title?: LocalText; address?: LocalText },
): BotSpec | null {
  const step = spec.steps[id];
  if (step?.type !== "place") return null;
  const { title: oldTitle, address: oldAddress, ...bare } = step;
  const blank = Object.fromEntries(spec.bot.languages.map((l) => [l, ""]));
  const title = change.title ?? oldTitle ?? blank;
  const address = change.address ?? oldAddress ?? blank;
  return put(spec, id, emptyText(title) && emptyText(address) ? bare : { ...bare, title, address });
}

/** Сколько знаков увидит клиент (без знаков оформления) и сколько принимает Telegram. */
export function textSize(step: Step, text: string): { used: number; max: number } {
  const caption = step.type === "message" && !!(step.media ?? step.album);
  return {
    used: parseMarkup(text).text.length,
    max: step.type === "poll" ? 300 : caption ? 1024 : 4096,
  };
}
