import { accessByClass, calendar } from "@/core/grade-subs/model";
import {
  clearBlocked,
  readConfig,
  readPurchases,
  readWeekMaterials,
} from "@/core/grade-subs/store.server";
import { sendWeekMaterials } from "./send.server";
import type { Bot } from "../update/bot";
import { GRADE_COPY } from "./copy";
import { classScreen, homeScreen, subjectScreen, weekTap, type Screen, type View } from "./screens";

/**
 * Адаптер Telegram для «Подписок по классам»: собирает вид покупателя
 * (настройка, календарь, его оплаченные недели), рисует экран, выдаёт файлы
 * открытой недели. Правила — в core/grade-subs/model, тексты — в ./copy.
 */
export async function gradeView(b: Bot, now = Date.now()): Promise<View> {
  const cfg = await readConfig(b.ctx);
  const weeks = calendar(cfg, b.ctx.timezone);
  const tg = b.customer.telegramId;
  const purchases = tg ? ((await readPurchases(b.ctx, cfg, tg)).get(tg) ?? []) : [];
  return {
    cfg,
    weeks,
    access: accessByClass(weeks, purchases),
    now,
    locale: b.locale,
    tz: b.ctx.timezone,
  };
}

async function show(b: Bot, screen: Screen, messageId?: number): Promise<void> {
  const body = {
    text: screen.text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: screen.keyboard },
  };
  if (messageId) {
    const r = await b.api.call("editMessageText", {
      chat_id: b.chatId,
      message_id: messageId,
      ...body,
    });
    // Старое сообщение не правится (удалено, слишком старое) — шлём новым.
    if (r.ok) return;
  }
  await b.api.call("sendMessage", { chat_id: b.chatId, ...body });
}

/** Кнопка «Мои классы»: список классов. */
export async function gradeHome(b: Bot, messageId?: number): Promise<void> {
  await show(b, homeScreen(await gradeView(b)), messageId);
}

/**
 * /start: список классов, а по ссылке `?start=gs_<класс>` (её выдаёт
 * оплаченный заказ) — сразу экран класса. Кто снова написал боту, тот его
 * разблокировал: отметку «заблокировал» снимаем.
 */
export async function gradeStart(b: Bot, payload: string): Promise<void> {
  const tg = b.customer.telegramId;
  if (tg) await clearBlocked(b.ctx, tg).catch(() => {});
  const v = await gradeView(b);
  const classId = /^gs_([a-z0-9_-]{1,12})$/.exec(payload)?.[1];
  const cls = classId ? v.cfg.classes.find((c) => c.id === classId) : undefined;
  await show(b, cls ? classScreen(v, cls) : homeScreen(v));
}

/** Нажатие кнопки с `gs:`. */
export async function gradeCallback(b: Bot, data: string, messageId?: number): Promise<void> {
  const [, kind, classId = "", subjectId = "", quarterId = "", no = ""] = data.split(":");
  const v = await gradeView(b);
  const cls = v.cfg.classes.find((c) => c.id === classId);
  if (kind === "h" || !cls) return show(b, homeScreen(v), messageId);
  if (kind === "c") return show(b, classScreen(v, cls), messageId);
  if (kind === "s") {
    const screen = subjectScreen(v, cls, subjectId, quarterId || null);
    return show(b, screen ?? classScreen(v, cls), messageId);
  }
  if (kind === "w") {
    const tap = weekTap(v, cls, subjectId, quarterId, Number(no));
    if (tap.kind === "missing") return show(b, classScreen(v, cls), messageId);
    if (tap.kind !== "open") {
      await b.api.call("sendMessage", {
        chat_id: b.chatId,
        text: tap.text,
        ...(tap.kind === "locked" && tap.keyboard.length
          ? { reply_markup: { inline_keyboard: tap.keyboard } }
          : {}),
      });
      return;
    }
    const mats = await readWeekMaterials(b.ctx, cls.id, subjectId, tap.week.key);
    if (mats.files.length + mats.links.length === 0) {
      await b.api.call("sendMessage", {
        chat_id: b.chatId,
        text: GRADE_COPY[b.locale].weekEmpty,
      });
      return;
    }
    await sendWeekMaterials(b.ctx, b.api, b.chatId, b.m, tap.title, mats, v.cfg.protect);
  }
}
