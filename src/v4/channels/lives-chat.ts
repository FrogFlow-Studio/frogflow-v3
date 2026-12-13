import type { V4Db } from "../core/db";
import { LESSON_CHAT_TEXTS, LIVE_CHAT_TEXTS } from "./buyer-texts";
import type { CardButton, CardLang, ShopCard } from "./card";

const { BTN, TITLE, NONE, NOW, PAST, LINK_SOON, NO_LINK, JOIN, RECORDING } = LIVE_CHAT_TEXTS;

/**
 * Эфиры курса в чате бота (157, как «📅 Эфиры» в v3): слово «эфиры» или кнопка
 * `lives` — расписание по действующим доступам. Ссылка на эфир — кнопкой, только
 * когда база её отдала (за 15 минут до начала и пока идёт), запись — с начала.
 * Прошедшие без записи не показываются; из прошедших с записью — три последних.
 */
export type BuyerLive = {
  course: string;
  liveId: string;
  title: string;
  startsAt: string;
  status: "upcoming" | "open" | "past";
  link: string | null;
  recording: string | null;
  /** Ссылка у эфира задана (саму её до открытия база не отдаёт). */
  hasLink: boolean;
};

const WORDS = new Set([
  "эфиры",
  "эфир",
  "мои эфиры",
  "вебинар",
  "вебинары",
  "эфирлер",
  "эфирлерім",
  "live",
  "lives",
  "live sessions",
  "webinar",
  "webinars",
  "efir",
  "efirlar",
  "efirlarim",
]);

const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Вся реплика — «эфиры» на одном из 4 языков. */
export function isLivesWord(text: string): boolean {
  return WORDS.has(norm(text));
}

export async function buyerLives(
  db: V4Db,
  botId: string,
  buyerId: string,
  now?: Date,
): Promise<BuyerLive[]> {
  const rows = await db.call("buyer_lives", {
    p_bot_id: botId,
    p_buyer_id: buyerId,
    ...(now ? { p_now: now.toISOString() } : {}),
  });
  return rows.map((r) => ({
    course: String(r.course),
    liveId: String(r.live_id),
    title: String(r.title),
    startsAt: new Date(String(r.starts_at)).toISOString(),
    status: r.status === "open" ? "open" : r.status === "past" ? "past" : "upcoming",
    link: typeof r.link === "string" ? r.link : null,
    recording: typeof r.recording === "string" ? r.recording : null,
    hasLink: r.has_link === true,
  }));
}

/** Дата и время в поясе магазина; пояс неизвестен — Алматы. */
const when = (iso: string, lang: CardLang, tz = "Asia/Almaty") => {
  const opts = {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  } as const;
  const locale = lang === "uz" ? "uz-UZ" : lang;
  try {
    return new Date(iso).toLocaleString(locale, { ...opts, timeZone: tz });
  } catch {
    return new Date(iso).toLocaleString(locale, { ...opts, timeZone: "Asia/Almaty" });
  }
};

/** Что показать: предстоящие и идущие все, прошедшие — только с записью, три последних. */
export function shownLives(lives: readonly BuyerLive[]): BuyerLive[] {
  const past = lives.filter((l) => l.status === "past" && l.recording).slice(-3);
  return [...past, ...lives.filter((l) => l.status !== "past")];
}

export function livesCard(lives: readonly BuyerLive[], lang: CardLang, tz?: string): ShopCard {
  const shown = shownLives(lives);
  const back: CardButton = { label: LESSON_CHAT_TEXTS.ALL[lang], data: "lessons" };
  if (!shown.length) return { screen: "lesson", text: NONE[lang], buttons: [back] };
  const lines = [TITLE[lang]];
  const buttons: CardButton[] = [];
  let course = "";
  for (const l of shown) {
    if (l.course !== course) {
      course = l.course;
      lines.push("", `«${course}»`);
    }
    const mark =
      l.status === "open" ? ` · ${NOW[lang]}` : l.status === "past" ? ` · ${PAST[lang]}` : "";
    lines.push(`${when(l.startsAt, lang, tz)} — ${l.title}${mark}`);
    if (l.status === "open" && l.link)
      buttons.push({ label: `${JOIN[lang]}: ${l.title}`.slice(0, 60), data: "lives", url: l.link });
    if (l.recording)
      buttons.push({
        label: `${RECORDING[lang]}: ${l.title}`.slice(0, 60),
        data: "lives",
        url: l.recording,
      });
  }
  const open = shown.find((l) => l.status === "open");
  const next = shown.find((l) => l.status === "upcoming");
  if (open && !open.link) lines.push("", NO_LINK[lang]);
  else if (next && !open) lines.push("", next.hasLink ? LINK_SOON[lang] : NO_LINK[lang]);
  return { screen: "lesson", text: lines.join("\n"), buttons: [...buttons.slice(0, 7), back] };
}

/** Кнопка «Эфиры» под списком уроков — только у кого эфиры есть. */
export const livesButton = (lang: CardLang): CardButton => ({ label: BTN[lang], data: "lives" });
