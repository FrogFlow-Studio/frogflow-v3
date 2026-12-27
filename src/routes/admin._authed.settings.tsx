import { createFileRoute, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { zernioStateFn, telegramStateFn } from "@/app/admin/connections.functions";
import { deliveryZonesFn } from "@/app/admin/delivery-zones.functions";
import { saveSettingsFn, settingsFn, setShopTimezoneFn } from "@/app/admin/settings.functions";
import { Badge, Card, Empty, ErrorBox, Field, PageTitle, useAction } from "@/app/ui";
import {
  entryMatches,
  entryVisible,
  recentEntries,
  settingsEntry,
  SETTINGS_REGISTRY,
} from "@/app/admin/settings/registry";
import {
  fieldGrid,
  SettingsFilterProvider,
  SettingsSection,
  type SettingsFilter,
} from "@/app/admin/settings/section";
import { Fold, FoldProvider } from "@/app/admin/settings/fold";
import { enabledSummary } from "@/app/admin/settings/summary";
import {
  DEFAULT_THEME,
  settingsThemeTitle,
  themeForHash,
  themeShows,
  visibleThemes,
  type ThemeChoice,
} from "@/app/admin/settings/nav";
import { lazyCard } from "@/app/admin/settings/lazy-card";
import { rowItems, rowLayout } from "@/app/admin/settings/rows";
import { HelpTip } from "@/app/admin/help-panel";
import { roleAllows } from "@/core/auth/roles";
import type { Locale } from "@/core/i18n/locale";
import { DELIVERY_NOTE_MAX } from "@/core/delivery/note";
import { adminT, type AdminKey } from "@/app/i18n/admin";
import { parseWebCheckout } from "@/core/storefront/web-checkout-settings";
import { ChannelsCard, DirectBotCard, TelegramCard } from "@/app/admin/settings/channels";
import { PushCard } from "@/app/admin/settings/push";
import { FulfillmentCard, ZonesCard } from "@/app/admin/settings/delivery";
import { AboutCard } from "@/app/admin/settings/about";
import { DesignCard } from "@/app/admin/settings/design";
import { MarketplaceCard } from "@/app/admin/settings/marketplace";
import { MinOrderCard } from "@/app/admin/settings/min-order";
import { CommunityCard } from "@/app/admin/settings/community";
import { FreeDeliveryCard } from "@/app/admin/settings/free-delivery";
import { Print3dCard } from "@/app/admin/settings/print3d";
import { LowStockCard, NotifyCard } from "@/app/admin/settings/notify";
import {
  PaymentMethods,
  ReceiptOcrCard,
  RobokassaCard,
  CryptoCard,
  KaspiCard,
  KaspiInvoiceCard,
  StripeCard,
  ProdamusCard,
  StarsCard,
} from "@/app/admin/settings/payments";
import { parseKaspiInvoice } from "@/core/payments/kaspi-invoice-pure";
import {
  LegalCard,
  PayReminderCard,
  EmailAskCard,
  ReceiptTextCard,
  PayChatCard,
  DirectTriageCard,
  SmartSearchCard,
  WatermarkCard,
  CourseInBotCard,
  WeeklyReportCard,
  AutoMessagesCard,
  ServiceNoticesCard,
} from "@/app/admin/settings/shop";

// Карточки за модулем или ролью: код приходит, только когда карточку показывают.
const DeleteShopCard = lazyCard<{ locale: Locale; shopName: string }>(
  () => import("@/app/admin/deletion-ui"),
  "DeleteShopCard",
);
const ChannelWizardCards = lazyCard<{ instagram: boolean; whatsapp: boolean }>(
  () => import("@/app/admin/settings/channel-wizard"),
  "ChannelWizardCards",
);
const IceBreakersCard = lazyCard<object>(
  () => import("@/app/admin/settings/ice-breakers"),
  "IceBreakersCard",
);
const CrmCard = lazyCard<object>(() => import("@/app/admin/settings/crm"), "CrmCard");
const ApiKeyCard = lazyCard<object>(() => import("@/app/admin/settings/api-key"), "ApiKeyCard");
const GiftWrapCard = lazyCard<object>(
  () => import("@/app/admin/settings/gift-wrap"),
  "GiftWrapCard",
);
const TeamCard = lazyCard<object>(() => import("@/app/admin/settings/team"), "TeamCard");
const TakeoutCard = lazyCard<object>(() => import("@/app/admin/settings/takeout"), "TakeoutCard");
const InviteCard = lazyCard<object>(() => import("@/app/admin/settings/invite"), "InviteCard");

export const Route = createFileRoute("/admin/_authed/settings")({
  loader: async ({ context }) => {
    const studio = context.shop.vertical === "print3d";
    const [settings, telegram, zones, zernio] = await Promise.all([
      settingsFn(),
      telegramStateFn(),
      studio ? [] : deliveryZonesFn(),
      studio ? null : zernioStateFn(),
    ]);
    return { ...settings, telegram, zones, zernio };
  },
  component: SettingsPage,
});

const CURRENCIES = ["KZT", "RUB", "USD", "EUR", "UZS", "KGS", "BYN", "UAH", "TRY", "AED"];
const TIMEZONES = [
  "Asia/Almaty",
  "Asia/Aqtobe",
  "Asia/Aqtau",
  "Europe/Moscow",
  "Europe/Samara",
  "Asia/Yekaterinburg",
  "Asia/Novosibirsk",
  "Asia/Tashkent",
  "Asia/Bishkek",
  "Europe/Minsk",
  "Europe/Kyiv",
  "Asia/Dubai",
  "Europe/Istanbul",
  "Asia/Baku",
  "Asia/Tbilisi",
  "Asia/Yerevan",
];

function SettingsPage() {
  const {
    settings,
    methods,
    ownerTelegramId,
    timezone,
    telegram,
    zones,
    zernio,
    smartSearchKey,
    ocrKey,
    pdfWatermark,
    courseInBot,
    lessonsByBot,
    proofEta,
    proofChecker,
    recentKeys,
  } = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = adminT(shop.locale);
  const studio = shop.vertical === "print3d";
  // Консультанту без продаж разделов оплаты нет — и в заголовке её нет.
  const pageTitle = studio || shop.sells === false ? t("nav.groupSettings") : t("settings.title");
  // Консультант без продаж (BOVI): витрины, баллов и выдачи материалов у него нет —
  // эти поля не рисуются и не сохраняются (их значения не трогаем).
  const sells = shop.sells !== false;
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  // Темы слева, открыта одна («Магазин»); «Все» — отдельный пункт.
  const [theme, setTheme] = useState<ThemeChoice>(DEFAULT_THEME);
  const [query, setQuery] = useState("");
  const text = (k: AdminKey, vars?: Record<string, string>) => t(k, vars);
  const availableEntries = SETTINGS_REGISTRY.filter((e) => entryVisible(e, shop));
  const visibleEntries = availableEntries.filter(
    (e) => themeShows(theme, e.theme, Boolean(query.trim())) && entryMatches(e, query, text),
  );
  const shown = new Set(visibleEntries.map((e) => e.id));
  const recent = recentEntries(recentKeys);
  const layout = rowLayout(rowItems(shown, recent));
  const filter: SettingsFilter = {
    shown,
    recent,
    available: studio ? new Set(availableEntries.map((e) => e.id)) : undefined,
    span: layout.span,
    order: layout.order,
  };
  // Якорь `#id` открывает тему своей карточки и прокручивает к ней — и при заходе,
  // и когда адрес меняется на этой же странице (Ctrl K, ссылка из текста).
  const hash = useRouterState({ select: (s) => s.location.hash });
  // Якорь применяется один раз на адрес: обновление данных магазина (новый объект
  // `shop`) не должно возвращать тему якоря после того, как человек выбрал «Все».
  const appliedHash = useRef<string | null>(null);
  useEffect(() => {
    if (appliedHash.current === hash) return;
    const target = themeForHash(hash);
    if (!target) return;
    const id = decodeURIComponent(hash.replace(/^#/, ""));
    const entry = settingsEntry(id);
    if (studio && entry && !entryVisible(entry, shop)) return;
    appliedHash.current = hash;
    setTheme(target);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
  }, [hash, shop, studio]);
  // Разделы с отдельной страницы — ссылкой, но только когда человек ищет или выбрал тему.
  const links = query.trim() || theme !== "all" ? visibleEntries.filter((e) => e.to) : [];
  const save = useAction(async (f: FormData) => {
    setSaved(false);
    await setShopTimezoneFn({ data: { timezone: String(f.get("shop_timezone") ?? "") } });
    await saveSettingsFn({
      data: {
        shop_name: String(f.get("shop_name")),
        shop_currency: String(f.get("shop_currency") || "KZT").toUpperCase(),
        ...(sells
          ? {
              shop_tagline: String(f.get("shop_tagline") ?? ""),
              storefront_accent: String(
                f.get("storefront_accent_on") ? f.get("storefront_accent") : "",
              ),
              instruction_caption: String(f.get("instruction_caption")),
            }
          : {}),
        ...(sells && shop.modules.web_storefront
          ? {
              storefront_checkout: JSON.stringify({
                enabled: Boolean(f.get("storefront_checkout")),
                tgLogin: Boolean(f.get("storefront_tg_login")),
              }),
            }
          : {}),
        admin_chat_id: String(f.get("admin_chat_id")),
        admin_contact_link: String(f.get("admin_contact_link")),
        ...(sells && (shop.modules.instagram || shop.modules.whatsapp)
          ? { delivery_email_note: String(f.get("delivery_email_note") ?? "") }
          : {}),
        ...(sells && shop.modules.loyalty
          ? {
              loyalty_earn_percent: String(f.get("loyalty_earn_percent") || "5"),
              loyalty_max_redeem_percent: String(f.get("loyalty_max_redeem_percent") || "100"),
            }
          : {}),
        ...(sells && shop.modules.multi_language
          ? { delivery_lang_timing: String(f.get("delivery_lang_timing") || "during") }
          : {}),
      },
    });
    setSaved(true);
    await router.invalidate();
  });
  const summary = enabledSummary({
    shop,
    settings,
    telegramConnected: telegram.connected,
    channels: zernio?.accounts ?? [],
    activePaymentCountries: methods.filter((m) => m.is_active).length,
    deliveryZones: zones.length,
    watermark: pdfWatermark,
    courseInBot,
  });
  const themeChips = (
    <div className="flex flex-wrap gap-1 md:flex-col md:flex-nowrap">
      {(["all", ...visibleThemes(shop)] as const).map((x) => (
        <button
          key={x}
          type="button"
          className={`btn-ghost text-sm md:text-left ${theme === x ? "font-medium text-accent" : ""}`}
          aria-pressed={theme === x}
          onClick={() => setTheme(x)}
        >
          {t(settingsThemeTitle(x, shop))}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <PageTitle title={pageTitle} />
      <section aria-label={t("settings19.summary")} className="mb-4" data-settings-summary>
        <h2 className="mb-2 text-sm font-semibold">{t("settings19.summary")}</h2>
        {summary.length === 0 ? (
          <p className="text-sm text-muted">{t("settings19.summary.none")}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {summary.map((item) => (
              <li key={`${item.id}:${item.label}`}>
                <Badge tone="ok">{t(item.label)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="mb-4 space-y-2">
        <input
          type="search"
          className="input"
          value={query}
          placeholder={t("settings19.search")}
          aria-label={t("settings19.search")}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[13rem_minmax(0,1fr)]">
        <nav className="min-w-0" aria-label={pageTitle}>
          {themeChips}
        </nav>
        <div className="min-w-0">
          {visibleEntries.length === 0 && <Empty>{t("settings19.empty")}</Empty>}
          {links.length > 0 && (
            <div className="mb-4 grid gap-3 sm:grid-cols-2">
              {links.map((e) => (
                <div key={e.id} className="card flex items-center justify-between gap-3 p-3">
                  <span>
                    <span className="block font-medium">{t(e.title, e.titleVars)}</span>
                    <span className="block text-xs text-muted">{t("settings19.elsewhere")}</span>
                  </span>
                  <a href={e.to} className="btn-secondary text-sm">
                    {t("settings19.open")}
                  </a>
                </div>
              ))}
            </div>
          )}
          <SettingsFilterProvider value={filter}>
            <FoldProvider query={query} hash={hash} offLabel={t("settings19.off")}>
              <div className="grid gap-4 lg:grid-cols-2">
                <SettingsSection id="telegram">
                  <TelegramCard telegram={telegram} />
                </SettingsSection>
                {(shop.modules.instagram || shop.modules.whatsapp) && (
                  <SettingsSection id="channel-wizard">
                    <ChannelWizardCards
                      instagram={shop.modules.instagram}
                      whatsapp={shop.modules.whatsapp}
                    />
                  </SettingsSection>
                )}
                {zernio && (shop.modules.instagram || shop.modules.whatsapp) && (
                  <SettingsSection id="instagram-whatsapp">
                    <ChannelsCard
                      zernio={zernio}
                      instagram={shop.modules.instagram}
                      whatsapp={shop.modules.whatsapp}
                    />
                  </SettingsSection>
                )}
                {shop.modules.instagram && (
                  <SettingsSection id="dbot-instagram">
                    <DirectBotCard platform="instagram" />
                  </SettingsSection>
                )}
                {shop.modules.instagram && shop.modules.dm_shop && (
                  <SettingsSection id="ice-breakers">
                    <IceBreakersCard />
                  </SettingsSection>
                )}
                {(shop.modules.instagram || shop.modules.whatsapp) &&
                  (shop.modules.dm_shop || shop.modules.wa_shop) && (
                    <SettingsSection id="direct-triage">
                      <DirectTriageCard settings={settings} />
                    </SettingsSection>
                  )}
                {shop.modules.whatsapp && (
                  <SettingsSection id="dbot-whatsapp">
                    <DirectBotCard platform="whatsapp" />
                  </SettingsSection>
                )}
                <SettingsSection id="shop">
                  <Card title={t("settings.shop.title")}>
                    <form
                      className="space-y-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void save.run(new FormData(e.currentTarget)).catch(() => {});
                      }}
                    >
                      <div className={fieldGrid}>
                        <Field label={t("settings.shop.name")}>
                          <input
                            className="input"
                            name="shop_name"
                            defaultValue={settings.shop_name ?? shop.name}
                          />
                        </Field>
                        <Field
                          label={t("settings.shop.adminChatId")}
                          help={<HelpTip article="settings-shop" anchor="shop-name" />}
                          hint={t("settings.shop.adminChatIdHint", {
                            owner: ownerTelegramId ? ` (${ownerTelegramId})` : "",
                          })}
                        >
                          <input
                            className="input"
                            name="admin_chat_id"
                            defaultValue={settings.admin_chat_id ?? ""}
                          />
                        </Field>
                        <Field
                          label={t("settings.shop.currency")}
                          help={<HelpTip article="settings-shop" anchor="shop-currency" />}
                          hint={t("settings.shop.currencyHint")}
                        >
                          <select
                            className="input"
                            name="shop_currency"
                            defaultValue={(settings.shop_currency ?? "KZT").toUpperCase()}
                          >
                            {CURRENCIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field
                          label={t("settings.shop.timezone")}
                          help={<HelpTip article="settings-shop" anchor="shop-currency" />}
                          hint={t("settings.shop.timezoneHint")}
                        >
                          <select
                            className="input"
                            name="shop_timezone"
                            defaultValue={timezone ?? ""}
                          >
                            <option value="">{t("settings.shop.timezoneDefault")}</option>
                            {TIMEZONES.map((z) => (
                              <option key={z} value={z}>
                                {z}
                              </option>
                            ))}
                          </select>
                        </Field>
                        {sells && (
                          <Field
                            label={t("settings.shop.tagline")}
                            hint={t("settings.shop.taglineHint")}
                          >
                            <input
                              className="input"
                              name="shop_tagline"
                              maxLength={160}
                              defaultValue={settings.shop_tagline ?? ""}
                            />
                          </Field>
                        )}
                        {sells && (
                          <Field
                            label={t("settings.shop.accent")}
                            help={<HelpTip article="settings-shop" anchor="shop-storefront" />}
                            hint={t("settings.shop.accentHint")}
                          >
                            <div className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                name="storefront_accent_on"
                                defaultChecked={Boolean(settings.storefront_accent)}
                              />
                              <input
                                type="color"
                                name="storefront_accent"
                                className="h-9 w-16 rounded border border-line"
                                defaultValue={settings.storefront_accent || "#2f9e5f"}
                              />
                            </div>
                          </Field>
                        )}
                        {sells && shop.modules.web_storefront && (
                          <Field
                            label={t("settings.shop.webCheckout")}
                            help={<HelpTip article="settings-shop" anchor="shop-storefront" />}
                            hint={t("settings.shop.webCheckoutHint")}
                          >
                            <input
                              type="checkbox"
                              name="storefront_checkout"
                              defaultChecked={
                                parseWebCheckout(settings.storefront_checkout ?? null).enabled
                              }
                            />
                          </Field>
                        )}
                        {sells && shop.modules.web_storefront && (
                          <Field
                            label={t("settings.shop.tgLogin")}
                            help={<HelpTip article="settings-shop" anchor="shop-storefront" />}
                            hint={t("settings.shop.tgLoginHint")}
                          >
                            <input
                              type="checkbox"
                              name="storefront_tg_login"
                              defaultChecked={
                                parseWebCheckout(settings.storefront_checkout ?? null).tgLogin
                              }
                            />
                          </Field>
                        )}
                        <Field
                          label={t("settings.shop.contactLink")}
                          help={<HelpTip article="settings-shop" anchor="shop-contact" />}
                        >
                          <input
                            className="input"
                            name="admin_contact_link"
                            defaultValue={settings.admin_contact_link ?? ""}
                            placeholder="https://t.me/username"
                          />
                        </Field>
                        {sells && shop.modules.loyalty && (
                          <Field
                            label={t("settings.shop.loyaltyPercent")}
                            help={<HelpTip article="settings-shop" anchor="shop-loyalty" />}
                            hint={t("settings.shop.loyaltyHint")}
                          >
                            <input
                              className="input"
                              name="loyalty_earn_percent"
                              type="number"
                              min={1}
                              max={100}
                              defaultValue={settings.loyalty_earn_percent ?? "5"}
                            />
                          </Field>
                        )}
                        {sells && shop.modules.loyalty && (
                          <Field
                            label={t("settings.shop.loyaltyMaxRedeem")}
                            help={<HelpTip article="settings-shop" anchor="shop-loyalty" />}
                            hint={t("settings.shop.loyaltyMaxRedeemHint")}
                          >
                            <input
                              className="input"
                              name="loyalty_max_redeem_percent"
                              type="number"
                              min={0}
                              max={100}
                              defaultValue={settings.loyalty_max_redeem_percent ?? "100"}
                            />
                          </Field>
                        )}
                        {sells && shop.modules.multi_language && (
                          <Field
                            label={t("settings.shop.langTiming")}
                            help={<HelpTip article="settings-shop" anchor="shop-lang" />}
                            hint={t("settings.shop.langTimingHint")}
                          >
                            <select
                              className="input"
                              name="delivery_lang_timing"
                              defaultValue={settings.delivery_lang_timing ?? "during"}
                            >
                              <option value="during">{t("settings.shop.langDuring")}</option>
                              <option value="before">{t("settings.shop.langBefore")}</option>
                            </select>
                          </Field>
                        )}
                      </div>
                      {sells && (
                        <div
                          className={
                            shop.modules.instagram || shop.modules.whatsapp
                              ? fieldGrid
                              : "grid gap-3"
                          }
                        >
                          <Field
                            label={t("settings.shop.instruction")}
                            help={<HelpTip article="settings-shop" anchor="shop-texts" />}
                          >
                            <textarea
                              className="input"
                              name="instruction_caption"
                              rows={3}
                              defaultValue={settings.instruction_caption ?? ""}
                            />
                          </Field>
                          {(shop.modules.instagram || shop.modules.whatsapp) && (
                            <Field
                              label={t("settings.shop.deliveryNote")}
                              help={<HelpTip article="settings-shop" anchor="shop-texts" />}
                              hint={t("settings.shop.deliveryNoteHint")}
                            >
                              <textarea
                                className="input"
                                name="delivery_email_note"
                                rows={3}
                                maxLength={DELIVERY_NOTE_MAX}
                                defaultValue={settings.delivery_email_note ?? ""}
                              />
                            </Field>
                          )}
                        </div>
                      )}
                      <div className="flex items-center gap-3">
                        <button className="btn-primary" disabled={save.busy}>
                          {t("common.save")}
                        </button>
                        {saved && <span className="text-xs text-ok">{t("settings.saved")}</span>}
                      </div>
                      <ErrorBox error={save.error} />
                    </form>
                  </Card>
                </SettingsSection>
                {shop.vertical === "print3d" && (
                  <SettingsSection id="print3d">
                    <Print3dCard settings={settings} />
                  </SettingsSection>
                )}
                <SettingsSection id="payment-methods">
                  <PaymentMethods methods={methods} settings={settings} />
                </SettingsSection>
                <SettingsSection id="fulfillment">
                  <FulfillmentCard settings={settings} />
                </SettingsSection>
                <SettingsSection id="min-order">
                  <MinOrderCard />
                </SettingsSection>
                {shop.modules.bundles && (
                  <SettingsSection id="gift-wrap">
                    <GiftWrapCard />
                  </SettingsSection>
                )}
                <SettingsSection id="community">
                  <CommunityCard />
                </SettingsSection>
                <SettingsSection id="about">
                  <AboutCard />
                </SettingsSection>
                <SettingsSection id="design">
                  <DesignCard />
                </SettingsSection>
                <SettingsSection id="marketplace">
                  <MarketplaceCard />
                </SettingsSection>
                <SettingsSection id="zones">
                  <ZonesCard zones={zones} />
                </SettingsSection>
                <SettingsSection id="free-delivery">
                  <FreeDeliveryCard />
                </SettingsSection>
                <SettingsSection id="watermark">
                  <Fold id="watermark" off={!pdfWatermark} title={t("settings.watermark.title")}>
                    <WatermarkCard enabled={pdfWatermark} />
                  </Fold>
                </SettingsSection>
                {shop.modules.courses && (
                  <SettingsSection id="course-in-bot">
                    <Fold
                      id="course-in-bot"
                      off={!courseInBot}
                      title={t("settings.courseInBot.title")}
                    >
                      <CourseInBotCard
                        enabled={courseInBot}
                        lessonsByBot={lessonsByBot}
                        proofEta={proofEta}
                        proofChecker={proofChecker}
                      />
                    </Fold>
                  </SettingsSection>
                )}
                {shop.modules.robokassa && (
                  <SettingsSection id="robokassa">
                    <Fold
                      id="robokassa"
                      off={settings.robokassa_enabled !== "true"}
                      title={t("settings.rk.title")}
                    >
                      <RobokassaCard settings={settings} />
                    </Fold>
                  </SettingsSection>
                )}
                {shop.modules.crypto && shop.role === "owner" && (
                  <SettingsSection id="crypto">
                    <Fold
                      id="crypto"
                      off={settings.crypto_enabled !== "true"}
                      title={t("settings.crypto.title")}
                    >
                      <CryptoCard settings={settings} />
                    </Fold>
                  </SettingsSection>
                )}
                {shop.modules.kaspi_pay && shop.role === "owner" && (
                  <SettingsSection id="kaspi">
                    <Fold
                      id="kaspi"
                      off={settings.kaspi_apipay_enabled !== "true"}
                      title={t("settings.kaspi.title")}
                    >
                      <KaspiCard settings={settings} />
                    </Fold>
                  </SettingsSection>
                )}
                {shop.role === "owner" && (
                  <SettingsSection id="kaspi-invoice">
                    <Fold
                      id="kaspi-invoice"
                      off={!parseKaspiInvoice(settings.kaspi_invoice).on}
                      title={t("settings.kaspiInvoice.title")}
                    >
                      <KaspiInvoiceCard settings={settings} />
                    </Fold>
                  </SettingsSection>
                )}
                {shop.modules.stripe && shop.role === "owner" && (
                  <SettingsSection id="stripe">
                    <Fold
                      id="stripe"
                      off={settings.stripe_enabled !== "true"}
                      title={t("settings.stripe.title")}
                    >
                      <StripeCard settings={settings} />
                    </Fold>
                  </SettingsSection>
                )}
                {shop.modules.prodamus && shop.role === "owner" && (
                  <SettingsSection id="prodamus">
                    <Fold
                      id="prodamus"
                      off={settings.prodamus_enabled !== "true"}
                      title={t("settings.prodamus.title")}
                    >
                      <ProdamusCard settings={settings} />
                    </Fold>
                  </SettingsSection>
                )}
                {shop.modules.telegram_stars && (
                  <SettingsSection id="stars">
                    <Fold
                      id="stars"
                      off={!(Number(String(settings.stars_rate ?? "").replace(",", ".")) > 0)}
                      title={t("settings.stars.title")}
                    >
                      <StarsCard settings={settings} />
                    </Fold>
                  </SettingsSection>
                )}
                {shop.modules.receipt_ocr && (
                  <SettingsSection id="receipt-ocr">
                    <Fold
                      id="receipt-ocr"
                      off={settings.receipt_ocr_auto === "false"}
                      title={t("settings.ocr.title")}
                    >
                      <ReceiptOcrCard settings={settings} hasKey={ocrKey} />
                    </Fold>
                  </SettingsSection>
                )}
                {shop.modules.smart_search && (
                  <SettingsSection id="smart-search">
                    <Fold
                      id="smart-search"
                      off={settings.smart_search_enabled !== "true"}
                      title={t("settings.ss.title")}
                    >
                      <SmartSearchCard settings={settings} hasKey={smartSearchKey} />
                    </Fold>
                  </SettingsSection>
                )}
                <SettingsSection id="weekly">
                  <Fold
                    id="weekly"
                    off={settings.weekly_report_enabled === "false"}
                    title={t("settings.weekly.title")}
                  >
                    <WeeklyReportCard settings={settings} />
                  </Fold>
                </SettingsSection>
                <SettingsSection id="auto-v3">
                  <Fold
                    id="auto-v3"
                    off={settings.auto_messages_v3 !== "true"}
                    title={t("settings.autoV3.title")}
                  >
                    <AutoMessagesCard settings={settings} />
                  </Fold>
                </SettingsSection>
                <SettingsSection id="service-notices">
                  <ServiceNoticesCard settings={settings} />
                </SettingsSection>
                <SettingsSection id="pay-remind">
                  <PayReminderCard settings={settings} />
                </SettingsSection>
                <SettingsSection id="email-ask">
                  <EmailAskCard settings={settings} />
                </SettingsSection>
                <SettingsSection id="receipt-text">
                  <ReceiptTextCard settings={settings} />
                </SettingsSection>
                <SettingsSection id="pay-chat">
                  <PayChatCard settings={settings} />
                </SettingsSection>
                {shop.modules.legal_docs && (
                  <SettingsSection id="legal">
                    <LegalCard settings={settings} />
                  </SettingsSection>
                )}
                {shop.modules.notify_in_bot && (
                  <SettingsSection id="notify">
                    <NotifyCard />
                  </SettingsSection>
                )}
                {shop.modules.stock && (
                  <SettingsSection id="low-stock">
                    <LowStockCard />
                  </SettingsSection>
                )}
                <SettingsSection id="push">
                  <PushCard />
                </SettingsSection>
                {shop.modules.crm_integration && (
                  <SettingsSection id="crm">
                    <CrmCard />
                  </SettingsSection>
                )}
                {shop.modules.public_api && shop.role === "owner" && (
                  <SettingsSection id="api">
                    <ApiKeyCard />
                  </SettingsSection>
                )}
                {shop.modules.admin_roles && shop.role === "owner" && (
                  <SettingsSection id="team">
                    <TeamCard />
                  </SettingsSection>
                )}
                {shop.role === "owner" && (
                  <SettingsSection id="takeout">
                    <TakeoutCard />
                  </SettingsSection>
                )}
                {roleAllows(shop.role, "admin") && (
                  <SettingsSection id="invite">
                    <InviteCard />
                  </SettingsSection>
                )}
                {shop.role === "owner" && !shop.deletionAt && (
                  <SettingsSection id="delete">
                    <DeleteShopCard locale={shop.locale} shopName={shop.name} />
                  </SettingsSection>
                )}
              </div>
            </FoldProvider>
          </SettingsFilterProvider>
        </div>
      </div>
    </>
  );
}
