import {
  accessByClass,
  accessEndsAt,
  calendar,
  latestOpened,
  PERIODS,
  todaySchoolDay,
  weekState,
  type Period,
} from "@/core/grade-subs/model";
import {
  clearBlocked,
  filterMaterialsByDay,
  filterSampleMaterials,
  gradeProductIds,
  hasSampleMaterials,
  hasWeekDays,
  materialsCount,
  materialsKey,
  parseWeekDay,
  readClassMaterials,
  readConfig,
  readPurchases,
  readWeekMaterials,
} from "@/core/grade-subs/store.server";
import { getProduct } from "@/core/catalog/catalog";
import { addToCart, clearCart } from "@/core/cart/cart";
import { formatMoney } from "@/core/money/money";
import { resolvePrice } from "@/core/pricing/pricing";
import { getSetting } from "@/core/settings/settings";
import { DELIVERY_BUDGET_MS } from "../deliver";
import { sendWeekMaterials, type GradeWatermark } from "./send.server";
import { mainMenu, type Bot } from "../update/bot";
import { startCheckout } from "../update/checkout";
import { GRADE_COPY, dayLabel, dayMonth } from "./copy";
import {
  classScreen,
  dayScreen,
  homeScreen,
  subjectScreen,
  weekScreen,
  weekTap,
  type Screen,
  type View,
} from "./screens";

/**
 * Адаптер Telegram для «Подписок по классам»: собирает вид покупателя
 * (настройка, календарь, его оплаченные недели, цены и заполненность недель),
 * рисует экран, запускает покупку в 1 клик и выдаёт файлы недели или дня.
 */
export async function gradeView(
  b: Bot,
  now = Date.now(),
  opts: { withPrices?: boolean; classIdForCounts?: string; classIdForSamples?: string } = {},
): Promise<View> {
  const cfg = await readConfig(b.ctx);
  const weeks = calendar(cfg, b.ctx.timezone);
  const tg = b.customer.telegramId;
  const purchases = tg ? ((await readPurchases(b.ctx, cfg, tg)).get(tg) ?? []) : [];

  let prices: Map<string, string> | undefined;
  if (opts.withPrices) {
    const pids = gradeProductIds(cfg);
    if (pids.length) {
      prices = new Map();
      const country = b.customer.state.country_code;
      await Promise.all(
        pids.map(async (pid) => {
          const p = await getProduct(b.ctx, pid).catch(() => null);
          if (!p || !p.is_active) return;
          const pr = await resolvePrice(b.ctx, p, country).catch(() => null);
          if (pr) prices!.set(pid, formatMoney(pr.amount, pr.currency));
        }),
      );
    }
  }

  let counts: Map<string, number> | undefined;
  let samples: Set<string> | undefined;
  const matClassId = opts.classIdForCounts ?? opts.classIdForSamples;
  if (matClassId) {
    const mats = await readClassMaterials(b.ctx, matClassId);
    if (opts.classIdForCounts) {
      counts = new Map();
      for (const [k, m] of mats) counts.set(k, materialsCount(m));
    }
    if (opts.classIdForSamples) {
      for (const m of mats.values()) {
        if (hasSampleMaterials(m)) {
          samples = new Set([opts.classIdForSamples]);
          break;
        }
      }
    }
  }

  return {
    cfg,
    weeks,
    access: accessByClass(weeks, purchases),
    now,
    locale: b.locale,
    tz: b.ctx.timezone,
    prices,
    counts,
    samples,
  };
}

/** Данные для водяного знака PDF: включён в модуле или в настройках магазина. */
async function watermarkFor(b: Bot, v: View, classId: string): Promise<GradeWatermark | null> {
  if (!v.cfg.watermark && b.ctx.tenant.settings.delivery?.pdf_watermark !== true) return null;
  const tg = b.customer.telegramId;
  let orderNo: number | null = null;
  if (tg) {
    const list = (await readPurchases(b.ctx, v.cfg, tg)).get(tg) ?? [];
    const mine = list.filter((p) => p.classId === classId && p.orderId > 0);
    if (mine.length) orderNo = mine.sort((a, b) => a.at - b.at).at(-1)!.orderId;
  }
  return {
    buyer: {
      display_name: [b.customer.firstName, b.customer.lastName].filter(Boolean).join(" ") || null,
      username: b.customer.username,
      telegram_id: tg ?? null,
    },
    orderNo,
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
 * /start: закрепляет нижнее меню («📚 Мои классы») и показывает список классов,
 * а по ссылке `?start=gs_<класс>` — сразу экран класса. Кто снова написал боту,
 * тот его разблокировал: отметку «заблокировал» снимаем.
 */
export async function gradeStart(b: Bot, payload: string): Promise<void> {
  const tg = b.customer.telegramId;
  if (tg) await clearBlocked(b.ctx, tg).catch(() => {});
  const classId = /^gs_([a-z0-9_-]{1,12})$/.exec(payload)?.[1];
  const v = await gradeView(b, Date.now(), {
    withPrices: Boolean(classId),
    classIdForSamples: classId,
  });
  const cls = classId ? v.cfg.classes.find((c) => c.id === classId) : undefined;
  // Закрепляем нижнюю кнопку «📚 Мои классы», чтобы учитель всегда мог вернуться к материалам.
  const shopName = (await getSetting(b.ctx, "shop_name")) ?? b.ctx.tenant.name;
  await b.api.call("sendMessage", {
    chat_id: b.chatId,
    text: GRADE_COPY[b.locale].welcomeBar(shopName),
    reply_markup: mainMenu(b),
  });
  await show(b, cls ? classScreen(v, cls) : homeScreen(v));
}

/** Нажатие кнопки с `gs:`. */
export async function gradeCallback(b: Bot, data: string, messageId?: number): Promise<void> {
  const [, kind, classId = "", a = "", c = "", d = "", e = ""] = data.split(":");
  const needPrices = kind === "c" || kind === "b";
  const needCounts = kind === "k" || kind === "s";
  const v = await gradeView(b, Date.now(), {
    withPrices: needPrices,
    classIdForCounts: needCounts ? classId : undefined,
    classIdForSamples: kind === "c" ? classId : undefined,
  });
  const cls = v.cfg.classes.find((x) => x.id === classId);
  if (kind === "h" || !cls) return show(b, homeScreen(v), messageId);
  if (kind === "c") return show(b, classScreen(v, cls), messageId);

  // Бесплатный пример материалов класса (без оплаты): всё, что продавец отметил значком 🎁.
  // Водяной знак на бесплатные примеры не ставим: они отдаются по file_id без нагрузки PDF.
  if (kind === "f") {
    const all = await readClassMaterials(b.ctx, cls.id);
    const deadline = Date.now() + DELIVERY_BUDGET_MS;
    let sentAny = false;
    for (const s of cls.subjects) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      const prefix = `gsub_m:${cls.id}:${s.id}:`;
      const files = [];
      const links = [];
      for (const [k, m] of all) {
        if (!k.startsWith(prefix)) continue;
        const sm = filterSampleMaterials(m);
        files.push(...sm.files);
        links.push(...sm.links);
      }
      if (!files.length && !links.length) continue;
      sentAny = true;
      await sendWeekMaterials(
        b.ctx,
        b.api,
        b.chatId,
        b.m,
        GRADE_COPY[b.locale].freeSampleTitle(s.title),
        { files, links },
        v.cfg.protect,
        left,
        null,
      );
    }
    if (!sentAny) {
      await b.api.call("sendMessage", {
        chat_id: b.chatId,
        text: GRADE_COPY[b.locale].freeSampleEmpty,
      });
    }
    return;
  }

  // Материалы на сегодня (Пн–Пт текущей открытой недели) по всем предметам класса.
  if (kind === "t") {
    const acc = v.access.get(cls.id);
    const ends = accessEndsAt(v.weeks, acc);
    const isActive = ends != null && ends > v.now;
    const latestIdx = isActive ? latestOpened(acc, v.weeks, v.now) : -1;
    if (latestIdx < 0) return show(b, classScreen(v, cls), messageId);
    const week = v.weeks[latestIdx]!;
    const today = todaySchoolDay(week.day, v.now, v.tz);
    if (!today) return show(b, classScreen(v, cls), messageId);
    const all = await readClassMaterials(b.ctx, cls.id);
    const wm = await watermarkFor(b, v, cls.id);
    const dLabel = dayLabel(week.day, today, v.locale);
    const deadline = Date.now() + DELIVERY_BUDGET_MS;
    let sentAny = false;
    for (const s of cls.subjects) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      const mats = all.get(materialsKey(cls.id, s.id, week.key));
      if (!mats || materialsCount(mats) === 0) continue;
      const chosen = hasWeekDays(mats) ? filterMaterialsByDay(mats, today) : mats;
      if (materialsCount(chosen) === 0) continue;
      sentAny = true;
      await sendWeekMaterials(
        b.ctx,
        b.api,
        b.chatId,
        b.m,
        GRADE_COPY[b.locale].weekFileDay(s.title, week.no, dLabel),
        chosen,
        v.cfg.protect,
        left,
        wm,
      );
    }
    if (!sentAny) {
      await b.api.call("sendMessage", {
        chat_id: b.chatId,
        text: GRADE_COPY[b.locale].todayEmpty,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: GRADE_COPY[b.locale].currentWeekBtn(week.no),
                callback_data: `gs:k:${cls.id}:${week.quarterId}:${week.no}`,
              },
            ],
          ],
        },
      });
    }
    return;
  }

  // Покупка тарифа в 1 клик: очищаем старую корзину, кладём выбранный срок и сразу в оплату.
  if (kind === "b") {
    const period = (PERIODS as readonly string[]).includes(a) ? (a as Period) : null;
    const pid = period && cls.open ? cls.products[period] : undefined;
    if (!pid) return show(b, classScreen(v, cls), messageId);
    const product = await getProduct(b.ctx, pid);
    if (!product || !product.is_active) {
      await b.api.call("sendMessage", { chat_id: b.chatId, text: b.m.productNotFound });
      return;
    }
    await clearCart(b.ctx, b.customer);
    await addToCart(b.ctx, b.customer, pid);
    return startCheckout(b);
  }

  // Экран недели класса: все предметы этой недели + «Скачать все материалы недели».
  if (kind === "k") {
    const quarterId = a;
    const no = Number(c);
    const week = v.weeks.find((w) => w.quarterId === quarterId && w.no === no);
    if (!week) return show(b, classScreen(v, cls), messageId);
    const paid = new Set(v.access.get(cls.id)?.weeks ?? []);
    const st = weekState(week, paid, v.now);
    if (st === "holiday") {
      await b.api.call("sendMessage", { chat_id: b.chatId, text: GRADE_COPY[b.locale].stHoliday });
      return;
    }
    if (st === "soon") {
      await b.api.call("sendMessage", {
        chat_id: b.chatId,
        text: GRADE_COPY[b.locale].weekSoon(dayMonth(week.startsAt, v.locale, v.tz)),
      });
      return;
    }
    if (st === "locked") {
      const hadSub = paid.size > 0;
      const canBuy = cls.open && PERIODS.some((p) => Boolean(cls.products[p]));
      await b.api.call("sendMessage", {
        chat_id: b.chatId,
        text: hadSub ? GRADE_COPY[b.locale].weekLocked : GRADE_COPY[b.locale].weekLockedNoSub,
        reply_markup: {
          inline_keyboard: canBuy
            ? [
                [
                  {
                    text: hadSub ? GRADE_COPY[b.locale].renew : GRADE_COPY[b.locale].buySub,
                    callback_data: `gs:c:${cls.id}`,
                  },
                ],
              ]
            : [],
        },
      });
      return;
    }
    const screen = weekScreen(v, cls, quarterId, no);
    return show(b, screen ?? classScreen(v, cls), messageId);
  }

  // Скачать все материалы недели по всем предметам разом.
  if (kind === "ka") {
    const quarterId = a;
    const no = Number(c);
    const week = v.weeks.find((w) => w.quarterId === quarterId && w.no === no);
    if (!week) return show(b, classScreen(v, cls), messageId);
    const paid = new Set(v.access.get(cls.id)?.weeks ?? []);
    if (weekState(week, paid, v.now) !== "open") return show(b, classScreen(v, cls), messageId);
    const all = await readClassMaterials(b.ctx, cls.id);
    const wm = await watermarkFor(b, v, cls.id);
    const deadline = Date.now() + DELIVERY_BUDGET_MS;
    let sentAny = false;
    for (const s of cls.subjects) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      const mats = all.get(materialsKey(cls.id, s.id, week.key));
      if (!mats || materialsCount(mats) === 0) continue;
      sentAny = true;
      await sendWeekMaterials(
        b.ctx,
        b.api,
        b.chatId,
        b.m,
        GRADE_COPY[b.locale].weekFile(s.title, week.no),
        mats,
        v.cfg.protect,
        left,
        wm,
      );
    }
    if (!sentAny) {
      await b.api.call("sendMessage", {
        chat_id: b.chatId,
        text: GRADE_COPY[b.locale].weekAllEmpty,
      });
    }
    return;
  }

  // Список недель предмета.
  if (kind === "s") {
    const screen = subjectScreen(v, cls, a, c || null);
    return show(b, screen ?? classScreen(v, cls), messageId);
  }

  // Нажатие на неделю предмета: если материалы разложены по дням (Пн–Пт), открываем выбор дня;
  // иначе сразу шлём файлы недели одним нажатием.
  if (kind === "w") {
    const subjectId = a;
    const quarterId = c;
    const no = Number(d);
    const tap = weekTap(v, cls, subjectId, quarterId, no);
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
    if (materialsCount(mats) === 0) {
      await b.api.call("sendMessage", {
        chat_id: b.chatId,
        text: GRADE_COPY[b.locale].weekEmpty,
      });
      return;
    }
    if (hasWeekDays(mats)) {
      const ds = dayScreen(v, cls, subjectId, tap.week, mats);
      if (ds) return show(b, ds, messageId);
    }
    const wm = await watermarkFor(b, v, cls.id);
    await sendWeekMaterials(
      b.ctx,
      b.api,
      b.chatId,
      b.m,
      tap.title,
      mats,
      v.cfg.protect,
      undefined,
      wm,
    );
    return;
  }

  // Выдача одного дня (`1..5`), общих материалов (`0`) или всей недели предмета (`a`).
  if (kind === "d") {
    const subjectId = a;
    const quarterId = c;
    const no = Number(d);
    const dayParam = e;
    const tap = weekTap(v, cls, subjectId, quarterId, no);
    if (tap.kind !== "open") return show(b, classScreen(v, cls), messageId);
    const mats = await readWeekMaterials(b.ctx, cls.id, subjectId, tap.week.key);
    const subject = cls.subjects.find((s) => s.id === subjectId);
    if (!subject) return show(b, classScreen(v, cls), messageId);
    const chosen =
      dayParam === "a"
        ? mats
        : dayParam === "0"
          ? filterMaterialsByDay(mats, 0)
          : (() => {
              const wd = parseWeekDay(Number(dayParam));
              return wd ? filterMaterialsByDay(mats, wd) : { files: [], links: [] };
            })();
    if (materialsCount(chosen) === 0) {
      await b.api.call("sendMessage", {
        chat_id: b.chatId,
        text: GRADE_COPY[b.locale].weekEmpty,
      });
      return;
    }
    const wd = dayParam !== "a" && dayParam !== "0" ? parseWeekDay(Number(dayParam)) : undefined;
    const title = wd
      ? GRADE_COPY[b.locale].weekFileDay(
          subject.title,
          tap.week.no,
          dayLabel(tap.week.day, wd, v.locale),
        )
      : tap.title;
    const wm = await watermarkFor(b, v, cls.id);
    await sendWeekMaterials(
      b.ctx,
      b.api,
      b.chatId,
      b.m,
      title,
      chosen,
      v.cfg.protect,
      undefined,
      wm,
    );
  }
}
