import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ASSISTANT_ACTIONS } from "./actions";
import { OPERATOR_ACTIONS } from "./operator";

/**
 * План 2А.4: каждая функция панели v4 — действие помощника. Новая функция
 * панели без действия и без строки в «ещё не подключены» роняет тест: её нужно
 * либо подключить к помощнику, либо осознанно записать в очередь ниже.
 * Очередь только сокращается.
 */
const COVERED: Record<string, string> = {
  v4OrdersFn: "list_orders",
  v4ReplySpeedFn: "reply_speed",
  v4DayCheckFn: "day_check",
  v4PromosFn: "list_promos",
  v4CreatePromoFn: "create_promo",
  v4TogglePromoFn: "set_promo_active",
  v4TrackFn: "send_tracking",
  v4CourierFn: "hand_to_courier",
  v4TodayFn: "shop_brief",
  v4AdvanceFn: "advance_order",
  v4BulkAdvanceFn: "advance_order",
  v4SaveProductFn: "add_product",
  v4PublishProductFn: "publish_product",
  v4CaseActionFn: "case_action",
  v4ReplyFn: "reply_case",
  v4QuickRepliesFn: "list_quick_replies",
  v4AddQuickReplyFn: "add_quick_reply",
  v4DeleteQuickReplyFn: "delete_quick_reply",
  v4OrderViewsFn: "list_order_views",
  v4SaveOrderViewFn: "save_order_view",
  v4DeleteOrderViewFn: "delete_order_view",
  v4RemindUnpaidFn: "remind_unpaid",
  v4CancelOrderFn: "cancel_order",
  v4PayOrderFn: "record_payment",
  v4RefundOrderFn: "refund_order",
  v4ProductLinksFn: "product_links",
  v4SetProductLinksFn: "set_product_links",
  v4ProductTextsFn: "product_texts",
  v4StreamsFn: "list_streams",
  v4AddStreamFn: "add_stream",
  v4DeleteStreamFn: "delete_stream",
  v4LivesFn: "list_lives",
  v4SaveLiveFn: "save_live",
  v4DeleteLiveFn: "delete_live",
  v4LessonDayFn: "set_lesson_day",
  v4LessonContentFn: "set_lesson_content",
  v4LessonQuizFn: "set_lesson_quiz",
  v4ClubChatFn: "set_club_chat",
  v4ClubBotsFn: "club_bots",
  v4StreamChatFn: "set_stream_chat",
  v4LostReportFn: "lost_report",
  v4LostReasonsFn: "lost_talks",
  v4FirstWeekFn: "first_week",
  v4StockForecastFn: "stock_forecast",
  v4BlockBuyerFn: "block_buyer",
  v4UnblockBuyerFn: "unblock_buyer",
  v4ForgetBuyerFn: "forget_buyer",
  v4GiveawaysFn: "list_giveaways",
  v4SaveGiveawayFn: "create_giveaway",
  v4CloseGiveawayFn: "close_giveaway",
  v4DrawGiveawayFn: "draw_giveaway",
  v4RerollGiveawayFn: "reroll_giveaway",
  v4IssueGiftFn: "issue_gift",
  v4RedeemGiftFn: "redeem_gift",
  v4NotifyPrefsFn: "set_notify_prefs",
  v4NotifyPrefsReadFn: "get_notify_prefs",
  // Черновик перевода в панели — один вызов модели; помощник сам и есть модель: переводит и сохраняет.
  v4TranslateProductFn: "set_product_text",
  v4SaveProductTextFn: "set_product_text",
  // ИИ-проверка анкеты в панели (тратит баланс, администратор) — один вызов модели; помощник
  // сам читает анкету (profile_check, get_seller_settings) и правит её тем же правом.
  v4ProfileCheckAiFn: "save_seller_settings",
  v4OfferToCaseFn: "offer_to_case",
  v4NoteFn: "note_case",
  v4BuyerCardFn: "buyer_card",
  v4BuyersFn: "list_buyers",
  v4SearchFn: "search_shop",
  v4FunnelsFn: "list_funnels",
  v4BroadcastFn: "broadcast",
  v4StocktakeFn: "move_stock",
  v4SetPreorderFn: "set_preorder",
  v4StockFn: "move_stock",
  v4AddLessonFn: "add_lesson",
  v4SaveMethodFn: "save_payment_method",
  v4SchoolFn: "list_lessons",
  v4HomeworkFn: "school_action",
  v4QuizFn: "school_action",
  v4PauseFn: "school_action",
  v4StudentFn: "student_card",
  v4CertificateFn: "issue_certificate",
  v4ExtendFn: "extend_access",
  v4SellerSettingsFn: "get_seller_settings",
  saveV4SellerSettingsFn: "save_seller_settings",
  saveV4QuietFn: "set_quiet_hours",
  v4RatesFn: "list_rates",
  v4SaveRateFn: "set_rate",
  v4CurrencyPricesFn: "currency_prices",
  v4SaveCurrencyPriceFn: "set_currency_price",
  v4VariantsFn: "list_variants",
  v4SaveVariantFn: "save_variant",
  v4SetVariantActiveFn: "set_variant_active",
  v4PointsFn: "get_points_settings",
  v4SavePointsFn: "set_points_rates",
  v4ProductBundleFn: "product_bundle",
  v4SetProductBundleFn: "set_product_bundle",
  // Срок читает list_products/помощник из ответа set_renew_days; отдельного чтения ему не нужно.
  v4RenewDaysFn: "product_renew_days",
  v4SetRenewDaysFn: "set_renew_days",
  v4ReviewsFn: "list_reviews",
  v4SaveReviewAskDaysFn: "set_review_ask_days",
  v4ClubWarnDaysFn: "club_warn_days",
  v4SetClubWarnDaysFn: "set_club_warn_days",
  v4AllLangsOfferFn: "all_langs_offer",
  v4SetAllLangsOfferFn: "set_all_langs_offer",
  v4ContactLinkFn: "contact_link",
  v4SetContactLinkFn: "set_contact_link",
  v4DeliveryNoteFn: "delivery_note",
  v4SetDeliveryNoteFn: "set_delivery_note",
  v4ProofEtaFn: "proof_eta",
  v4SetProofEtaFn: "set_proof_eta",
  v4LessonsByBotFn: "lessons_by_bot",
  v4SetLessonsByBotFn: "set_lessons_by_bot",
  v4PdfWatermarkFn: "pdf_watermark",
  v4SetPdfWatermarkFn: "set_pdf_watermark",
  v4WinbackFn: "get_winback",
  v4SaveWinbackFn: "set_winback",
  v4BirthdayFn: "get_birthday",
  v4SaveBirthdayFn: "set_birthday",
  v4SimilarFn: "get_similar",
  v4SaveSimilarFn: "set_similar",
  v4ProductQuizFn: "get_quiz",
  v4SaveProductQuizFn: "set_quiz",
  v4TicketsFn: "list_tickets",
  v4TicketHistoryFn: "ticket_history",
  v4UpdateTicketFn: "update_ticket",
  v4PipelineFn: "pipeline_board",
  v4SaveLeadFn: "save_lead",
  v4MoveLeadFn: "move_lead",
  v4LimitedOffersFn: "list_limited_offers",
  v4SaveLimitedOfferFn: "start_limited_offer",
  v4StopLimitedOfferFn: "stop_limited_offer",
  v4AnnounceLimitedOfferFn: "announce_limited_offer",
  v4SetTicketOverdueFn: "set_ticket_overdue_hours",
  v4CrmFn: "get_crm_hook",
  v4SaveCrmFn: "set_crm_hook",
  v4RetryCrmFn: "retry_crm_event",
  v4OrderLegalFn: "get_order_buyer_legal",
  v4SaveOrderLegalFn: "save_order_buyer_legal",
};

/** Ещё не подключены. Пусто с 29.11: новая функция панели — сразу действие помощника. */
const PENDING = new Set<string>([
  // Каталог файлом и из Google Таблицы (152): файл выбирается в браузере, таблица —
  // предпросмотр и галочки продавца; помощнику в чат передать нечего.
  "v4ImportCatalogFn",
  "v4CatalogSheetFn",
  "v4PreviewCatalogSheetFn",
  "v4SaveCatalogSheetFn",
  "v4DisconnectCatalogSheetFn",
  // Разделы каталога (153): помощник заведёт их позже, вместе с карточкой товара.
  "v4CategoriesFn",
  "v4SaveCategoryFn",
  "v4DeleteCategoryFn",
  "v4SetCategoryProductsFn",
  // День рождения покупателя (143): помощник ставит его позже, вместе с карточкой покупателя.
  "v4SetBuyerBirthdayFn",
  // Файлы, фото и курс товара (079): загрузка идёт из браузера в хранилище —
  // помощнику нечего передать в чат.
  "v4ProductFilesFn",
  "v4AddProductFileFn",
  "v4RemoveProductFileFn",
  "v4ProductPhotosFn",
  "v4SetProductPhotosFn",
  // Файл чека (14.7): ссылка на 10 минут открывается в браузере продавца — в чат её не передать.
  "v4ReceiptLinkFn",
  // «Проверить вебхук» (128): запрос с сервера на адрес продавца прямо сейчас — проверка
  // для того, кто настраивает CRM у себя; помощник видит итог в журнале (get_crm_hook).
  "v4TestCrmFn",
  // PDF счёта и акта (136): файл скачивается в браузере продавца — в чат его не передать.
  "v4OrderDocFn",
  // Примеры ниши (137): набор из шаблонов v3 кладёт кнопка пустого каталога.
  "v4ApplyStarterFn",
  // Фото упаковки (138): снимок загружается из браузера в хранилище.
  "v4OrderPhotoFn",
  // Видео-кружок товара (139): файл загружается из браузера.
  "v4ProductCircleFn",
  "v4SetProductCircleFn",
]);

/** Сам помощник — не функция панели, которую надо ему отдавать. */
const SELF = new Set(["v4AssistantFn"]);

function panelFns(): string[] {
  const dir = "src/app/admin";
  return readdirSync(dir)
    .filter((f) => /^v4-.*\.functions\.ts$/.test(f))
    .flatMap((f) =>
      [
        ...readFileSync(join(dir, f), "utf8").matchAll(/^export const (\w+) = createServerFn/gm),
      ].map((m) => m[1]!),
    )
    .filter((f) => !SELF.has(f));
}

describe("помощник покрывает панель v4", () => {
  it("каждая функция панели — действие помощника или записана в очередь", () => {
    const missing = panelFns().filter((f) => !COVERED[f] && !PENDING.has(f));
    expect(missing).toEqual([]);
  });

  it("подключённые указывают на настоящие действия; очередь не держит подключённых и удалённых", () => {
    const names = new Set(ASSISTANT_ACTIONS.map((a) => a.name));
    for (const action of Object.values(COVERED)) expect(names.has(action)).toBe(true);
    const fns = new Set(panelFns());
    for (const f of PENDING) {
      expect(COVERED[f]).toBeUndefined();
      expect(fns.has(f)).toBe(true);
    }
  });
});

/** Минимальная роль функции панели по её гварду: requireAdminRole("x") или просто чтение. */
function panelRoles(): Map<string, string> {
  const dir = "src/app/admin";
  const roles = new Map<string, string>();
  for (const f of readdirSync(dir).filter((f) => /^v4-.*\.functions\.ts$/.test(f))) {
    for (const part of readFileSync(join(dir, f), "utf8")
      .split(/^export const /m)
      .slice(1)) {
      const name = /^(\w+)/.exec(part)?.[1];
      if (!name) continue;
      // Деньги с правкой (requireAdminFinance({ edit: true })) — всё, кроме
      // наблюдателя; бухгалтеру помощник не положен вовсе (actionsFor).
      const role =
        /requireAdminRole\("(\w+)"/.exec(part)?.[1] ??
        /requireAdminModule\("\w+", "(\w+)"/.exec(part)?.[1] ??
        (/requireAdminFinance\(\{ edit: true/.test(part) ? "manager" : null) ??
        "viewer";
      roles.set(name, role);
    }
  }
  return roles;
}

describe("в инструментах модели только то, что действие правда делает (21.1, 21.4)", () => {
  it("ни одно действие не отвечает «сделайте в панели»", () => {
    for (const f of [
      "src/v4/assistant/actions.ts",
      ...readdirSync("src/v4/assistant/actions").map((n) => `src/v4/assistant/actions/${n}`),
      "src/v4/assistant/operator.ts",
    ])
      expect(readFileSync(f, "utf8")).not.toMatch(/use_panel/);
  });
});

describe("роль помощника = роль кнопки панели", () => {
  it("действие требует ту же минимальную роль, что и функция панели", () => {
    const roles = panelRoles();
    const mismatch = Object.entries(COVERED)
      .map(([fn, action]) => ({
        fn,
        action,
        panel: roles.get(fn),
        assistant: ASSISTANT_ACTIONS.find((a) => a.name === action)?.minRole,
      }))
      .filter((r) => r.panel !== r.assistant);
    expect(mismatch).toEqual([]);
  });
});

/** Пульт оператора v4: каждая функция — действие помощника оператора. */
const OPERATOR_COVERED: Record<string, string> = {
  v4MoneyFn: "money",
  v4QueueFn: "queue",
  v4AttentionFn: "attention",
  v4AttentionCloseFn: "close_case",
  v4ClientCardFn: "client_card",
  v4LookFn: "client_card",
  v4MoveFn: "shop_check",
  v4MovePrepareFn: "prepare_move",
  v4MoveSwitchFn: "switch_move",
};
const OPERATOR_SELF = new Set(["v4OperatorAssistantFn"]);

describe("помощник оператора покрывает пульт v4", () => {
  it("каждая функция пульта v4 — действие помощника оператора", () => {
    const dir = "src/app/operator";
    const fns = readdirSync(dir)
      .filter((f) => /^v4-.*\.functions\.ts$/.test(f))
      .flatMap((f) =>
        [
          ...readFileSync(join(dir, f), "utf8").matchAll(/^export const (\w+) = createServerFn/gm),
        ].map((m) => m[1]!),
      )
      .filter((f) => !OPERATOR_SELF.has(f));
    expect(fns.filter((f) => !OPERATOR_COVERED[f])).toEqual([]);
    const names = new Set(OPERATOR_ACTIONS.map((a) => a.name));
    for (const action of Object.values(OPERATOR_COVERED)) expect(names.has(action)).toBe(true);
  });
});

/** Модуль тарифа функции панели по её гварду: requireAdminModule("x", …). */
function panelModules(): Map<string, string | null> {
  const dir = "src/app/admin";
  const mods = new Map<string, string | null>();
  for (const f of readdirSync(dir).filter((f) => /^v4-.*\.functions\.ts$/.test(f))) {
    for (const part of readFileSync(join(dir, f), "utf8")
      .split(/^export const /m)
      .slice(1)) {
      const name = /^(\w+)/.exec(part)?.[1];
      if (!name) continue;
      mods.set(
        name,
        /requireAdminModule\("(\w+)"/.exec(part)?.[1] ?? /modules\.(\w+)\)/.exec(part)?.[1] ?? null,
      );
    }
  }
  return mods;
}

describe("модуль тарифа помощника = модуль кнопки панели (21.3)", () => {
  it("функция панели закрыта модулем — действие помощника закрыто тем же модулем", () => {
    const mods = panelModules();
    const mismatch = Object.entries(COVERED)
      .map(([fn, action]) => ({
        fn,
        action,
        panel: mods.get(fn) ?? null,
        assistant: ASSISTANT_ACTIONS.find((a) => a.name === action)?.module ?? null,
      }))
      .filter((r) => r.panel !== null && r.panel !== r.assistant);
    expect(mismatch).toEqual([]);
  });
});

describe("действия помощника разложены по разделам (21.7)", () => {
  it("ни один файл действий не разрастается в один список на всё", () => {
    const files = [
      "src/v4/assistant/actions.ts",
      ...readdirSync("src/v4/assistant/actions").map((n) => `src/v4/assistant/actions/${n}`),
    ];
    for (const f of files) expect(readFileSync(f, "utf8").split("\n").length).toBeLessThan(800);
  });

  it("у каждого действия одно имя", () => {
    const names = ASSISTANT_ACTIONS.map((a) => a.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
