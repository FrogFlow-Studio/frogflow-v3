import { num, str, type AssistantAction } from "./kit";

/** Товары-наборы (состав), товары-подписки (срок напоминания), оценки покупателей и квиз-подбор. */
export const COMPOSITE_ACTIONS: AssistantAction[] = [
  {
    name: "product_bundle",
    description:
      "Состав товара-набора: составляющие (id, название, штук на набор, остаток) и сколько наборов собирается из остатков. Пустой список — товар не набор.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    module: "bundles",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { productBundle } = await import("../../core/bundle-product");
      return { ok: true, data: await productBundle(ctx.db, ctx.botId, productId) };
    },
  },
  {
    name: "set_product_bundle",
    description:
      "Сделать товар набором: parts — составляющие [{product_id, qty}] (до 20, штук 1–99). Продажа набора списывает составляющие со склада, отмена возвращает. Пустой список — товар снова обычный. Набор в наборе нельзя. Откат вернёт прежний состав.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        parts: {
          type: "array",
          maxItems: 20,
          items: {
            type: "object",
            properties: { product_id: { type: "string" }, qty: { type: "integer", minimum: 1 } },
            required: ["product_id", "qty"],
          },
        },
      },
      required: ["product_id", "parts"],
    },
    minRole: "manager",
    write: true,
    module: "bundles",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const raw = Array.isArray(input.parts) ? (input.parts as Record<string, unknown>[]) : null;
      const parts = raw?.map((x) => ({ productId: str(x?.product_id), qty: num(x?.qty) }));
      if (!productId || !parts || parts.some((x) => !x.productId || x.qty == null))
        return { ok: false, reason: "bad_input" };
      const { productBundle, setProductBundle } = await import("../../core/bundle-product");
      const before = (await productBundle(ctx.db, ctx.botId, productId)).items.map((i) => ({
        productId: i.productId,
        qty: i.qty,
      }));
      const r = await setProductBundle(ctx.db, {
        botId: ctx.botId,
        productId,
        parts: parts as { productId: string; qty: number }[],
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { items: r.items, active: r.active },
            before: { productId, parts: before },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; parts?: unknown } | null;
      const productId = str(b?.productId);
      if (!productId || !Array.isArray(b?.parts)) return false;
      const { setProductBundle } = await import("../../core/bundle-product");
      const r = await setProductBundle(ctx.db, {
        botId: ctx.botId,
        productId,
        parts: (b.parts as { productId: string; qty: number }[]).map((x) => ({
          productId: String(x.productId),
          qty: Number(x.qty),
        })),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "product_renew_days",
    description:
      "Срок подписки товара: через сколько дней после оплаченного заказа покупателю напомнят продлить; null — товар не подписка.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    module: "subscriptions",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { productRenewDays } = await import("../../core/renewals");
      return { ok: true, data: { days: await productRenewDays(ctx.db, ctx.botId, productId) } };
    },
  },
  {
    name: "set_renew_days",
    description:
      "Сделать товар подпиской: days — через сколько дней после оплаченного заказа напомнить покупателю продлить (7–365), null — не подписка. Автосписания нет: покупатель жмёт «Продлить» и оформляет заново. Откат вернёт прежний срок.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        days: { type: ["integer", "null"], minimum: 7, maximum: 365 },
      },
      required: ["product_id", "days"],
    },
    minRole: "manager",
    write: true,
    module: "subscriptions",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const days = input.days === null ? null : num(input.days);
      if (!productId || (input.days !== null && days === null))
        return { ok: false, reason: "bad_input" };
      const { productRenewDays, setRenewDays } = await import("../../core/renewals");
      const before = await productRenewDays(ctx.db, ctx.botId, productId);
      const r = await setRenewDays(ctx.db, { botId: ctx.botId, productId, days });
      return r.ok
        ? { ok: true, data: { days: r.days }, before: { productId, days: before } }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; days?: unknown } | null;
      const productId = str(b?.productId);
      if (!productId) return false;
      const { setRenewDays } = await import("../../core/renewals");
      const days = b?.days == null ? null : Number(b.days);
      return (await setRenewDays(ctx.db, { botId: ctx.botId, productId, days })).ok;
    },
  },
  {
    name: "list_reviews",
    description:
      "Оценки покупателей (1–5), новые сверху, по 50: товар, покупатель, оценка, текст (у перенесённых из v3), дата; page — номер страницы с 0. Плюс через сколько дней после выдачи бот просит оценить.",
    input: { type: "object", properties: { page: { type: "integer", minimum: 0 } } },
    minRole: "viewer",
    write: false,
    module: "review_request",
    run: async (ctx, input) => {
      const page = input.page == null ? 0 : num(input.page);
      if (page === null || page < 0) return { ok: false, reason: "bad_input" };
      const { listReviews, reviewAskDays } = await import("../../core/reviews");
      return {
        ok: true,
        data: {
          askDays: await reviewAskDays(ctx.db, ctx.botId),
          ...(await listReviews(ctx.db, ctx.botId, page)),
        },
      };
    },
  },
  {
    name: "set_review_ask_days",
    description:
      "Через сколько дней после выдачи заказа бот один раз попросит покупателя оценить товар (1–30). Откат вернёт прежний срок.",
    input: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 30 } },
      required: ["days"],
    },
    minRole: "manager",
    write: true,
    module: "review_request",
    run: async (ctx, input) => {
      const days = num(input.days);
      if (days === null) return { ok: false, reason: "bad_input" };
      const { reviewAskDays, setReviewAskDays } = await import("../../core/reviews");
      const before = await reviewAskDays(ctx.db, ctx.botId);
      const r = await setReviewAskDays(ctx.db, { botId: ctx.botId, days });
      return r.ok
        ? { ok: true, data: { days: r.days }, before: { days: before } }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const days = Number((e.before as { days?: unknown } | null)?.days);
      if (!Number.isInteger(days)) return false;
      const { setReviewAskDays } = await import("../../core/reviews");
      return (await setReviewAskDays(ctx.db, { botId: ctx.botId, days })).ok;
    },
  },
  {
    name: "club_warn_days",
    description:
      "За сколько дней до конца срока клуба бот напоминает участнику продлить: first — первое, second — второе (меньше первого; null — второго нет). Одно на все клубы магазина.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { clubWarnDays } = await import("../../core/club-warn");
      return { ok: true, data: await clubWarnDays(ctx.db, ctx.botId) };
    },
  },
  {
    name: "set_club_warn_days",
    description:
      "Напоминания о продлении клуба для всех клубов магазина: first — за сколько дней до конца срока первое (1–30), second — второе, меньше первого, или null, чтобы напоминание было одно. Откат вернёт прежние дни.",
    input: {
      type: "object",
      properties: {
        first: { type: "integer", minimum: 1, maximum: 30 },
        second: { type: ["integer", "null"], minimum: 1, maximum: 29 },
      },
      required: ["first"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const first = num(input.first);
      const second = input.second == null ? null : num(input.second);
      if (first === null || (input.second != null && second === null))
        return { ok: false, reason: "bad_input" };
      const { clubWarnDays, setClubWarnDays } = await import("../../core/club-warn");
      const before = await clubWarnDays(ctx.db, ctx.botId);
      const r = await setClubWarnDays(ctx.db, { botId: ctx.botId, first, second });
      return r.ok ? { ok: true, data: r.value, before } : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { first?: unknown; second?: unknown } | null;
      const first = Number(b?.first);
      const second = b?.second == null ? null : Number(b.second);
      if (!Number.isInteger(first) || (second !== null && !Number.isInteger(second))) return false;
      const { setClubWarnDays } = await import("../../core/club-warn");
      return (await setClubWarnDays(ctx.db, { botId: ctx.botId, first, second })).ok;
    },
  },
  {
    name: "all_langs_offer",
    description:
      "Предлагает ли магазин «Все языки ×N»: на карточке неоплаченного заказа без скидок кнопка, цена строки цифрового товара с файлами на N языках ×N, покупатель получает файлы на всех языках. Одно на магазин.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { allLangsOffer } = await import("../../core/all-langs");
      return { ok: true, data: { on: await allLangsOffer(ctx.db, ctx.botId) } };
    },
  },
  {
    name: "set_all_langs_offer",
    description:
      "Включить (on: true) или выключить кнопку «Все языки ×N» на карточке заказа для всех цифровых товаров магазина с файлами на нескольких языках. Уже выбранное в открытых заказах остаётся. Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: { on: { type: "boolean" } },
      required: ["on"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      if (typeof input.on !== "boolean") return { ok: false, reason: "bad_input" };
      const { allLangsOffer, setAllLangsOffer } = await import("../../core/all-langs");
      const before = await allLangsOffer(ctx.db, ctx.botId);
      const ok = await setAllLangsOffer(ctx.db, { botId: ctx.botId, on: input.on });
      return ok ? { ok: true, data: { on: input.on }, before } : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      if (typeof e.before !== "boolean") return false;
      const { setAllLangsOffer } = await import("../../core/all-langs");
      return setAllLangsOffer(ctx.db, { botId: ctx.botId, on: e.before });
    },
  },
  {
    name: "delivery_note",
    description:
      "Приписка продавца к сообщению о выдаче в Instagram и WhatsApp (его правило, например «повторная отправка платная»). null — приписки нет.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { deliveryNote } = await import("../../core/delivery-note");
      return { ok: true, data: { note: await deliveryNote(ctx.db, ctx.botId) } };
    },
  },
  {
    name: "set_delivery_note",
    description:
      "Задать приписку к сообщению о выдаче (до 1000 знаков, абзацы можно; в Telegram не добавляется); пустая строка или null — убрать. Откат вернёт прежнюю.",
    input: {
      type: "object",
      properties: { note: { type: ["string", "null"], maxLength: 1000 } },
      required: ["note"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      if (input.note !== null && typeof input.note !== "string")
        return { ok: false, reason: "bad_input" };
      const { deliveryNote, setDeliveryNote } = await import("../../core/delivery-note");
      const before = await deliveryNote(ctx.db, ctx.botId);
      const ok = await setDeliveryNote(ctx.db, { botId: ctx.botId, note: input.note });
      return ok
        ? { ok: true, data: { note: await deliveryNote(ctx.db, ctx.botId) }, before }
        : { ok: false, reason: "bad_input" };
    },
    undo: async (ctx, e) => {
      if (e.before !== null && typeof e.before !== "string") return false;
      const { setDeliveryNote } = await import("../../core/delivery-note");
      return setDeliveryNote(ctx.db, { botId: ctx.botId, note: e.before });
    },
  },
  {
    name: "pdf_watermark",
    description:
      "Включён ли водяной знак на PDF: в кабинете покупатель скачивает копию с его именем и номером заказа на каждой странице.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { pdfWatermark } = await import("../../core/pdf-watermark");
      return { ok: true, data: { on: await pdfWatermark(ctx.db, ctx.botId) } };
    },
  },
  {
    name: "set_pdf_watermark",
    description:
      "Включить или выключить водяной знак на PDF (имя покупателя латиницей и номер заказа на каждой странице). Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: { on: { type: "boolean" } },
      required: ["on"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      if (typeof input.on !== "boolean") return { ok: false, reason: "bad_input" };
      const { pdfWatermark, setPdfWatermark } = await import("../../core/pdf-watermark");
      const before = await pdfWatermark(ctx.db, ctx.botId);
      const on = await setPdfWatermark(ctx.db, { botId: ctx.botId, on: input.on });
      return { ok: true, data: { on }, before };
    },
    undo: async (ctx, e) => {
      if (typeof e.before !== "boolean") return false;
      const { setPdfWatermark } = await import("../../core/pdf-watermark");
      await setPdfWatermark(ctx.db, { botId: ctx.botId, on: e.before });
      return true;
    },
  },
  {
    name: "proof_eta",
    description:
      "«Чек получен — кто проверит»: on — покупатель, приславший чек, видит «Чек получен. <кто> проверит его и подтвердит заказ…» вместо общего «Чек у продавца на проверке»; checker — кто проверяет (null — «Продавец»).",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { proofEta } = await import("../../core/proof-eta");
      return { ok: true, data: await proofEta(ctx.db, ctx.botId) };
    },
  },
  {
    name: "set_proof_eta",
    description:
      "Включить или выключить текст «Чек получен — кто проверит»; checker — кто проверяет, до 40 знаков (пусто или null — «Продавец»). Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: {
        on: { type: "boolean" },
        checker: { type: ["string", "null"], maxLength: 40 },
      },
      required: ["on"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      if (typeof input.on !== "boolean") return { ok: false, reason: "bad_input" };
      const checker = input.checker ?? null;
      if (checker !== null && typeof checker !== "string")
        return { ok: false, reason: "bad_input" };
      const { proofEta, setProofEta } = await import("../../core/proof-eta");
      const before = await proofEta(ctx.db, ctx.botId);
      const ok = await setProofEta(ctx.db, { botId: ctx.botId, on: input.on, checker });
      return ok
        ? { ok: true, data: await proofEta(ctx.db, ctx.botId), before }
        : { ok: false, reason: "bad_input" };
    },
    undo: async (ctx, e) => {
      const b = e.before as { on?: unknown; checker?: unknown } | null;
      if (typeof b?.on !== "boolean") return false;
      const { setProofEta } = await import("../../core/proof-eta");
      return setProofEta(ctx.db, {
        botId: ctx.botId,
        on: b.on,
        checker: typeof b.checker === "string" ? b.checker : null,
      });
    },
  },
  {
    name: "lessons_by_bot",
    description:
      "Включены ли уроки сообщением боту: продавец шлёт своему боту в личку ссылку с подписью «1.2 Материалы» — урок добавляется в курс.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    module: "courses",
    run: async (ctx) => {
      const { lessonsByBot } = await import("../../core/lessons-by-bot");
      return { ok: true, data: { on: await lessonsByBot(ctx.db, ctx.botId) } };
    },
  },
  {
    name: "set_lessons_by_bot",
    description:
      "Включить или выключить уроки сообщением боту (ссылка с подписью в личке бота — урок в курс; видео файлом не принимается). Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: { on: { type: "boolean" } },
      required: ["on"],
    },
    minRole: "manager",
    write: true,
    module: "courses",
    run: async (ctx, input) => {
      if (typeof input.on !== "boolean") return { ok: false, reason: "bad_input" };
      const { lessonsByBot, setLessonsByBot } = await import("../../core/lessons-by-bot");
      const before = await lessonsByBot(ctx.db, ctx.botId);
      const on = await setLessonsByBot(ctx.db, { botId: ctx.botId, on: input.on });
      return { ok: true, data: { on }, before };
    },
    undo: async (ctx, e) => {
      if (typeof e.before !== "boolean") return false;
      const { setLessonsByBot } = await import("../../core/lessons-by-bot");
      await setLessonsByBot(ctx.db, { botId: ctx.botId, on: e.before });
      return true;
    },
  },
  {
    name: "contact_link",
    description:
      "Ссылка «связаться с продавцом» (@ник, t.me, сайт или телефон): бот показывает её покупателю после «Позвать человека», если модуль «Поддержка» выключен. null — ссылки нет.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { contactLink } = await import("../../core/contact-link");
      return { ok: true, data: { link: await contactLink(ctx.db, ctx.botId) } };
    },
  },
  {
    name: "set_contact_link",
    description:
      "Задать ссылку «связаться с продавцом» одной строкой до 200 знаков (@ник, t.me, сайт или телефон); пустая строка или null — убрать. Откат вернёт прежнюю.",
    input: {
      type: "object",
      properties: { link: { type: ["string", "null"], maxLength: 200 } },
      required: ["link"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      if (input.link !== null && typeof input.link !== "string")
        return { ok: false, reason: "bad_input" };
      const { contactLink, setContactLink } = await import("../../core/contact-link");
      const before = await contactLink(ctx.db, ctx.botId);
      const ok = await setContactLink(ctx.db, { botId: ctx.botId, link: input.link });
      return ok
        ? { ok: true, data: { link: await contactLink(ctx.db, ctx.botId) }, before }
        : { ok: false, reason: "bad_input" };
    },
    undo: async (ctx, e) => {
      if (e.before !== null && typeof e.before !== "string") return false;
      const { setContactLink } = await import("../../core/contact-link");
      return setContactLink(ctx.db, { botId: ctx.botId, link: e.before });
    },
  },
  {
    name: "get_quiz",
    description:
      "Квиз-подбор: вступление и вопросы (до 5), у каждого варианты (до 6) с тегами. Бот подбирает до трёх товаров, в названии, ключевых словах или описании которых есть теги ответов.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    module: "quiz",
    run: async (ctx) => {
      const { quizOf } = await import("../../core/quiz");
      return { ok: true, data: await quizOf(ctx.db, ctx.botId) };
    },
  },
  {
    name: "set_quiz",
    description:
      "Записать квиз целиком: intro (до 500), questions — до 5 вопросов {text (до 300), options: до 6 {label (до 40), tags: начала слов, по которым искать товар}}. Вопрос без текста или с одним вариантом отбрасывается. Пустой список вопросов выключает квиз. Откат вернёт прежний.",
    input: {
      type: "object",
      properties: {
        intro: { type: "string", maxLength: 500 },
        questions: {
          type: "array",
          maxItems: 5,
          items: {
            type: "object",
            properties: {
              text: { type: "string", maxLength: 300 },
              options: {
                type: "array",
                maxItems: 6,
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string", maxLength: 40 },
                    tags: { type: "array", items: { type: "string" }, maxItems: 10 },
                  },
                  required: ["label", "tags"],
                },
              },
            },
            required: ["text", "options"],
          },
        },
      },
      required: ["intro", "questions"],
    },
    minRole: "manager",
    write: true,
    module: "quiz",
    run: async (ctx, input) => {
      if (!Array.isArray(input.questions)) return { ok: false, reason: "bad_input" };
      const { quizOf, setQuiz } = await import("../../core/quiz");
      const before = await quizOf(ctx.db, ctx.botId);
      const saved = await setQuiz(ctx.db, ctx.botId, {
        intro: typeof input.intro === "string" ? input.intro : "",
        questions: input.questions as never,
      });
      return { ok: true, data: saved, before };
    },
    undo: async (ctx, e) => {
      const b = e.before as { intro?: unknown; questions?: unknown } | null;
      if (!b || !Array.isArray(b.questions)) return false;
      const { setQuiz } = await import("../../core/quiz");
      await setQuiz(ctx.db, ctx.botId, {
        intro: typeof b.intro === "string" ? b.intro : "",
        questions: b.questions as never,
      });
      return true;
    },
  },
];
