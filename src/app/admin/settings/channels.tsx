import { isConsultantShop } from "@/app/admin/nav-model";
import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  connectTelegramAdminFn,
  disconnectZernioAccountFn,
  syncZernioAccountsFn,
  zernioConnectLinkFn,
  zernioStateFn,
  telegramStateFn,
} from "@/app/admin/connections.functions";
import { Badge, Card, ErrorBox, Field, Switch, useAction } from "@/app/ui";
import {
  checkBotFn,
  directBotSettingsFn,
  repairBotFn,
  saveDirectBotSettingsFn,
  saveSecondBotButtonFn,
  secondBotButtonFn,
} from "@/app/admin/channels.functions";
import { type DirectBotSettings } from "@/core/instagram/direct-bot-settings";
import type { InstallError } from "@/channels/telegram/bot-check";
import { adminT, intlLocale, type AdminKey } from "@/app/i18n/admin";
import { settingsRoute } from "./route";
import { roleAllows } from "@/core/auth/roles";
import { HelpTip } from "@/app/admin/help-panel";

type TelegramState = Awaited<ReturnType<typeof telegramStateFn>>;
type BotCheckState = Awaited<ReturnType<typeof checkBotFn>>;

const CHECK_MARK = { ok: "✅", fail: "⚠️", unknown: "❔" } as const;

/** «Проверить бота» / «Починить»: результат по пунктам, тексты на языке продавца. */
function BotCheckPanel() {
  const { shop } = settingsRoute.useRouteContext();
  const t = adminT(shop.locale);
  const [check, setCheck] = useState<BotCheckState | null>(null);
  const [installError, setInstallError] = useState<InstallError | null>(null);
  const run = useAction(async () => {
    setInstallError(null);
    setCheck(await checkBotFn());
  });
  const repair = useAction(async () => {
    const r = await repairBotFn();
    setCheck(r.check);
    setInstallError(r.installError ?? null);
  });
  const busy = run.busy || repair.busy;
  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void run.run().catch(() => {})}
        >
          {t("settings.tg.checkBot")}
        </button>
        <HelpTip article="settings-channels" anchor="telegram-check" />
        {check && !check.ok && !check.skipped && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void repair.run().catch(() => {})}
          >
            {t("settings.tg.repair")}
          </button>
        )}
      </div>
      {check?.skipped && (
        <p className="mt-2 text-sm text-muted">{t(`settings.tg.skip.${check.skipped}`)}</p>
      )}
      {check && !check.skipped && (
        <ul className="mt-2 space-y-1 text-sm">
          {check.items.map((i) => (
            <li key={i.key}>
              {CHECK_MARK[i.status]}{" "}
              {t(
                (i.code === "late"
                  ? "settings.tg.check.late"
                  : `settings.tg.check.${i.key}.${i.code}`) as AdminKey,
                i.params,
              )}
            </li>
          ))}
        </ul>
      )}
      {check?.ok && <p className="mt-2 text-sm text-ok">{t("settings.tg.checkOk")}</p>}
      {installError && (
        <p className="mt-2 text-sm text-warn">
          {installError.code === "telegram"
            ? t("settings.tg.repairFailed.telegram", { reason: installError.reason })
            : t("settings.tg.repairFailed.unknown")}
        </p>
      )}
      <ErrorBox error={run.error ?? repair.error} />
    </div>
  );
}

/** Кастомная кнопка перехода на второй бот (или любую ссылку) прямо в нижнем меню Telegram. */
function SecondBotButtonPanel() {
  const { shop } = settingsRoute.useRouteContext();
  const t = adminT(shop.locale);
  const owner = roleAllows(shop.role, "admin");
  const [state, setState] = useState<{
    enabled: boolean;
    label: string;
    text: string;
    url: string;
  } | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void secondBotButtonFn()
      .then((r) => setState(r))
      .catch(() => setState({ enabled: false, label: "", text: "", url: "" }));
  }, []);

  const save = useAction(async () => {
    if (!state) return;
    const res = await saveSecondBotButtonFn({ data: state });
    setState(res);
    setSaved(true);
  });

  if (!state) return null;

  return (
    <div className="mt-4 border-t border-line pt-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">{t("settings.tg.secondBot.title")}</h3>
          <p className="text-xs text-muted">{t("settings.tg.secondBot.hint")}</p>
        </div>
        <Switch
          checked={state.enabled}
          disabled={!owner}
          label={t("settings.tg.secondBot.title")}
          onChange={(enabled) => {
            setSaved(false);
            setState((s) =>
              s
                ? {
                    ...s,
                    enabled,
                    label:
                      enabled && !s.label ? t("settings.tg.secondBot.labelPlaceholder") : s.label,
                    text: enabled && !s.text ? t("settings.tg.secondBot.textPlaceholder") : s.text,
                  }
                : s,
            );
          }}
        />
      </div>
      <form
        className="mt-3 space-y-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          void save.run().catch(() => {});
        }}
      >
        {state.enabled && (
          <>
            <Field label={t("settings.tg.secondBot.label")}>
              <input
                className="input"
                maxLength={32}
                disabled={!owner}
                placeholder={t("settings.tg.secondBot.labelPlaceholder")}
                value={state.label}
                onChange={(e) => (
                  setSaved(false),
                  setState((s) => (s ? { ...s, label: e.target.value } : s))
                )}
              />
            </Field>
            <Field label={t("settings.tg.secondBot.url")} hint={t("settings.tg.secondBot.urlHint")}>
              <input
                className="input"
                maxLength={500}
                disabled={!owner}
                placeholder="@second_bot"
                value={state.url}
                onChange={(e) => (
                  setSaved(false),
                  setState((s) => (s ? { ...s, url: e.target.value } : s))
                )}
              />
            </Field>
            <Field label={t("settings.tg.secondBot.text")}>
              <textarea
                className="input min-h-16"
                maxLength={1000}
                disabled={!owner}
                placeholder={t("settings.tg.secondBot.textPlaceholder")}
                value={state.text}
                onChange={(e) => (
                  setSaved(false),
                  setState((s) => (s ? { ...s, text: e.target.value } : s))
                )}
              />
            </Field>
          </>
        )}
        {owner && (
          <div className="flex items-center gap-3">
            <button className="btn-secondary text-xs" disabled={save.busy}>
              {t("common.save")}
            </button>
            {saved && <span className="text-xs text-ok">{t("settings.saved")}</span>}
          </div>
        )}
        <ErrorBox error={save.error} />
      </form>
    </div>
  );
}

export function TelegramCard({ telegram }: { telegram: TelegramState }) {
  const router = useRouter();
  const { shop } = settingsRoute.useRouteContext();
  const t = adminT(shop.locale);
  const [result, setResult] = useState<string | null>(null);
  const connect = useAction(async (token: string) => {
    const r = await connectTelegramAdminFn({ data: { token } });
    setResult(
      r.webhook?.ok
        ? t("settings.tg.connected", { username: r.username ?? "" })
        : t("settings.tg.webhookFailed", {
            error: r.webhook?.error ?? t("settings.tg.unknown"),
          }),
    );
    await router.invalidate();
  });
  const ok = telegram.connected && telegram.servedBy === "v2" && telegram.webhook?.ok;
  const dead = telegram.webhook?.tokenDead === true;
  return (
    <Card
      title={t("settings.tg.title")}
      actions={
        telegram.connected ? (
          <Badge tone={ok ? "ok" : dead ? "danger" : "warn"}>
            {ok
              ? t("settings.tg.working", { username: telegram.username ?? "" })
              : t(dead ? "settings.tg.tokenDead" : "settings.tg.checkWebhook", {
                  username: telegram.username ?? t("settings.tg.botFallback"),
                })}
          </Badge>
        ) : (
          <Badge>{t("settings.tg.notConnected")}</Badge>
        )
      }
    >
      <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-muted">
        <li>
          {t("settings.tg.step1Before")}{" "}
          <a
            className="text-accent hover:underline"
            href="https://t.me/BotFather"
            target="_blank"
            rel="noreferrer"
          >
            @BotFather
          </a>
          {t("settings.tg.step1Middle")} <code>/newbot</code>
          {t("settings.tg.step1After")}
        </li>
        <li>
          {t("settings.tg.step2Before")} <code>123456789:AA…</code> {t("settings.tg.step2After")}
        </li>
      </ol>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          void connect
            .run(String(new FormData(form).get("token")).trim())
            .then(() => form.reset())
            .catch(() => {});
        }}
      >
        <input
          className="input"
          name="token"
          placeholder={
            telegram.connected ? t("settings.tg.tokenNew") : t("settings.tg.tokenPlaceholder")
          }
          autoComplete="off"
          required
        />
        <button className="btn-primary shrink-0" disabled={connect.busy}>
          {telegram.connected ? t("settings.tg.replace") : t("settings.tg.connect")}
        </button>
      </form>
      {result && <p className="mt-2 text-sm text-muted">{result}</p>}
      <ErrorBox error={connect.error} />
      {telegram.connected && <BotCheckPanel />}
      {telegram.connected && <SecondBotButtonPanel />}
      {dead && <p className="mt-2 text-xs text-danger">{t("settings.tg.tokenDeadHint")}</p>}
      {telegram.connected && telegram.webhook && !telegram.webhook.ok && !dead && (
        <p className="mt-2 text-xs text-warn">
          {t("settings.tg.webhookNow", {
            url: telegram.webhook.url ?? t("settings.tg.webhookNone"),
          })}{" "}
          {telegram.servedBy !== "v2" ? t("settings.tg.legacy") : t("settings.tg.reinstall")}
        </p>
      )}
    </Card>
  );
}

type ZernioState = Awaited<ReturnType<typeof zernioStateFn>>;

const CHANNEL_LABEL: Record<string, string> = { instagram: "Instagram", whatsapp: "WhatsApp" };

export function ChannelsCard({
  zernio,
  instagram,
  whatsapp,
}: {
  zernio: ZernioState;
  instagram: boolean;
  whatsapp: boolean;
}) {
  const router = useRouter();
  const { shop } = settingsRoute.useRouteContext();
  const t = adminT(shop.locale);
  const [note, setNote] = useState<string | null>(null);
  const connect = useAction(async (platform: "instagram" | "whatsapp") => {
    const r = await zernioConnectLinkFn({ data: { platform } });
    window.location.assign(r.url);
  });
  const sync = useAction(async () => {
    const r = await syncZernioAccountsFn();
    setNote(
      r.accounts.length
        ? t("settings.ch.syncedCount", { n: r.accounts.length })
        : t("settings.ch.syncedNone"),
    );
    await router.invalidate();
  });
  const owner = roleAllows(shop.role, "admin");
  const disconnect = useAction(async (id: string, name: string) => {
    if (!window.confirm(t("settings.ch.disconnectConfirm", { name }))) return;
    await disconnectZernioAccountFn({ data: { accountId: id } });
    setNote(t("settings.ch.disconnected"));
    await router.invalidate();
  });
  // Возврат из авторизации Zernio: подтянуть аккаунты и убрать метку из адреса.
  useEffect(() => {
    if (!window.location.search.includes("zernio=connected")) return;
    window.history.replaceState(null, "", window.location.pathname);
    void sync.run().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const live = zernio.accounts.filter((a) => !a.expired).length;
  return (
    <Card
      title={t("settings.ch.title")}
      actions={
        live > 0 ? (
          <Badge tone="ok">
            {live === 1
              ? t("settings.ch.liveOne", { n: live })
              : t("settings.ch.liveMany", { n: live })}
          </Badge>
        ) : (
          <Badge>{t("settings.ch.notConnected")}</Badge>
        )
      }
    >
      <p className="mb-3 text-sm text-muted">{t("settings.ch.intro")}</p>
      {!zernio.configured && (
        <p className="mb-3 rounded-md border border-warn/40 bg-warn/15 px-3 py-2 text-sm">
          {t("settings.ch.notConfigured")}
        </p>
      )}
      {(zernio.accounts.length > 0 || zernio.manualIds.length > 0) && (
        <ul className="mb-3 divide-y divide-line rounded-md border border-line text-sm">
          {zernio.accounts.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span>
                <span className="font-medium">{CHANNEL_LABEL[a.platform] ?? a.platform}</span>{" "}
                <span className="text-muted">
                  {a.username ? `@${a.username}` : (a.name ?? a.id)}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <Badge tone={a.expired ? "warn" : "ok"}>
                  {a.expired ? t("settings.ch.expired") : t("settings.ch.working")}
                </Badge>
                {owner && (
                  <button
                    type="button"
                    className="btn-secondary text-xs"
                    disabled={disconnect.busy}
                    onClick={() =>
                      void disconnect
                        .run(a.id, a.username ? `@${a.username}` : (a.name ?? a.id))
                        .catch(() => {})
                    }
                  >
                    {t("settings.ch.disconnect")}
                  </button>
                )}
              </span>
            </li>
          ))}
          {zernio.manualIds.map((id) => (
            <li key={id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="text-muted">{t("settings.ch.account", { id })}</span>
              <span className="flex items-center gap-2">
                <Badge>{t("settings.ch.byOperator")}</Badge>
                {owner && (
                  <button
                    type="button"
                    className="btn-secondary text-xs"
                    disabled={disconnect.busy}
                    onClick={() => void disconnect.run(id, id).catch(() => {})}
                  >
                    {t("settings.ch.disconnect")}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {instagram && (
          <button
            type="button"
            className="btn-primary"
            disabled={connect.busy || !zernio.configured}
            onClick={() => void connect.run("instagram").catch(() => {})}
          >
            {t("settings.ch.connectInstagram")}
          </button>
        )}
        {whatsapp && (
          <button
            type="button"
            className="btn-primary"
            disabled={connect.busy || !zernio.configured}
            onClick={() => void connect.run("whatsapp").catch(() => {})}
          >
            {t("settings.ch.connectWhatsapp")}
          </button>
        )}
        <button
          type="button"
          className="btn-secondary"
          disabled={sync.busy || !zernio.configured}
          onClick={() => void sync.run().catch(() => {})}
        >
          {t("settings.ch.refresh")}
        </button>
      </div>
      {note && <p className="mt-2 text-sm text-muted">{note}</p>}
      {zernio.syncedAt && (
        <p className="mt-2 text-xs text-muted">
          {t("settings.ch.updatedAt", {
            date: new Date(zernio.syncedAt).toLocaleString(intlLocale(shop.locale)),
          })}
        </p>
      )}
      <ErrorBox error={connect.error ?? sync.error ?? disconnect.error} />
    </Card>
  );
}

/**
 * Автоответчик канала: тумблер, область ответов, слова-вызовы, ответ на
 * непонятное, что из магазина включено. Ключи те же, что в v1.
 */
export function DirectBotCard({ platform }: { platform: "instagram" | "whatsapp" }) {
  const { shop } = settingsRoute.useRouteContext();
  const t = adminT(shop.locale);
  const [s, setS] = useState<(DirectBotSettings & { triggersText: string }) | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void directBotSettingsFn({ data: { platform } }).then((r) =>
      setS({ ...r, triggersText: r.triggers.join(", ") }),
    );
  }, [platform]);
  const save = useAction(async () => {
    if (!s) return;
    await saveDirectBotSettingsFn({
      data: {
        platform,
        enabled: s.enabled,
        scope: s.scope,
        triggers: s.triggersText,
        script: s.script,
        features: s.features,
        sellerPause: s.sellerPause,
        ignoreExcluded: s.ignoreExcluded,
        notifyTemplate: s.notifyTemplate,
      },
    });
    setSaved(true);
  });
  const owner = roleAllows(shop.role, "admin");
  // Консультант без продаж (BOVI): отвечает консультант, тумблер канала он не
  // читает, магазина в переписке нет (handle-message). Действуют только пауза
  // после ответа руками (при модуле магазина канала) и настройки WhatsApp.
  const sells = shop.sells !== false;
  // Кнопку «Купить» под ответом ставит ИИ-консультант: магазину этих настроек не показываем.
  const consultant = isConsultantShop(shop.vertical);
  const pauseApplies =
    sells || Boolean(platform === "whatsapp" ? shop.modules.wa_shop : shop.modules.dm_shop);
  const editable = sells || pauseApplies || platform === "whatsapp";
  const feature = (k: keyof DirectBotSettings["features"], label: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={s?.features[k] ?? true}
        disabled={!owner}
        onChange={(e) => s && setS({ ...s, features: { ...s.features, [k]: e.target.checked } })}
      />
      {label}
    </label>
  );
  return (
    <Card
      title={t("settings.dbot.title", { channel: CHANNEL_LABEL[platform] ?? platform })}
      actions={
        s &&
        sells && (
          <div className="flex items-center gap-2">
            <Switch
              checked={s.enabled}
              onChange={(on) => owner && setS({ ...s, enabled: on })}
              label={t("settings.dbot.enabled")}
            />
            <HelpTip article="settings-channels" anchor="dbot-enabled" />
          </div>
        )
      }
    >
      {!s ? (
        <p className="text-sm text-muted">…</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setSaved(false);
            void save.run().catch(() => {});
          }}
        >
          {sells ? (
            <p className="text-sm text-muted">{t("settings.dbot.intro")}</p>
          ) : (
            <p className="text-sm text-muted">
              {t("settings.dbot.introConsultant")}{" "}
              <Link to="/admin/consultant" className="text-accent hover:underline">
                {t("settings.dbot.openConsultant")}
              </Link>
            </p>
          )}
          {sells && (
            <Field
              label={t("settings.dbot.scope")}
              help={<HelpTip article="settings-channels" anchor="dbot-scope" />}
            >
              <div className="space-y-1 text-sm">
                {(["purchases", "all"] as const).map((v) => (
                  <label key={v} className="flex items-start gap-2">
                    <input
                      type="radio"
                      name={`scope-${platform}`}
                      checked={s.scope === v}
                      disabled={!owner}
                      onChange={() => setS({ ...s, scope: v })}
                    />
                    <span>
                      {t(`settings.dbot.scope.${v}`)}
                      <span className="block text-xs text-muted">
                        {t(`settings.dbot.scope.${v}Hint`)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </Field>
          )}
          {sells && (
            <Field
              label={t("settings.dbot.triggers")}
              help={<HelpTip article="settings-channels" anchor="dbot-triggers" />}
              hint={t("settings.dbot.triggersHint")}
            >
              <input
                className="input"
                value={s.triggersText}
                disabled={!owner}
                placeholder={t("settings.dbot.triggersPlaceholder")}
                onChange={(e) => setS({ ...s, triggersText: e.target.value })}
              />
            </Field>
          )}
          {pauseApplies && (
            <Field
              label={t("settings.dbot.sellerPause")}
              help={<HelpTip article="settings-channels" anchor="dbot-pause" />}
              hint={t(
                sells ? "settings.dbot.sellerPauseHint" : "settings.dbot.sellerPauseHintConsultant",
              )}
            >
              <select
                className="input"
                value={s.sellerPause}
                disabled={!owner}
                onChange={(e) =>
                  setS({ ...s, sellerPause: e.target.value as DirectBotSettings["sellerPause"] })
                }
              >
                {(["15", "30", "60", "day"] as const).map((v) => (
                  <option key={v} value={v}>
                    {t(`settings.dbot.sellerPause.${v}`)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {sells && (
            <Field
              label={t("settings.dbot.script")}
              help={<HelpTip article="settings-channels" anchor="dbot-triggers" />}
              hint={t("settings.dbot.scriptHint")}
            >
              <textarea
                className="input min-h-20"
                value={s.script}
                disabled={!owner}
                placeholder={t("settings.dbot.scriptPlaceholder")}
                onChange={(e) => setS({ ...s, script: e.target.value })}
              />
            </Field>
          )}
          {sells && (
            <Field
              label={t("settings.dbot.features")}
              help={<HelpTip article="settings-channels" anchor="dbot-features" />}
            >
              <div className="grid grid-cols-2 gap-1">
                {feature("catalog", t("settings.dbot.feature.catalog"))}
                {feature("search", t("settings.dbot.feature.search"))}
                {feature("cart", t("settings.dbot.feature.cart"))}
                {feature("checkout", t("settings.dbot.feature.checkout"))}
              </div>
              {platform === "instagram" && (
                <div className="mt-1">
                  {feature("express", t("settings.dbot.feature.express"))}
                  <p className="text-xs text-muted">
                    {t("settings.dbot.feature.expressHint")}{" "}
                    <HelpTip article="settings-channels" anchor="dbot-express" />
                  </p>
                </div>
              )}
              {consultant && (
                <>
                  <div className="mt-1">
                    {feature("buy_button", t("settings.dbot.feature.buyButton"))}
                    <p className="text-xs text-muted">
                      {t("settings.dbot.feature.buyButtonHint")}{" "}
                      <HelpTip article="settings-channels" anchor="dbot-buy-button" />
                    </p>
                  </div>
                  <div className="mt-1">
                    {feature("buy_button_photo", t("settings.dbot.feature.buyButtonPhoto"))}
                    <p className="text-xs text-muted">
                      {t("settings.dbot.feature.buyButtonPhotoHint")}{" "}
                      <HelpTip article="settings-channels" anchor="dbot-buy-button-photo" />
                    </p>
                  </div>
                  <div className="mt-1">
                    {feature("buy_reminder", t("settings.dbot.feature.buyReminder"))}
                    <p className="text-xs text-muted">
                      {t("settings.dbot.feature.buyReminderHint")}{" "}
                      <HelpTip article="settings-channels" anchor="dbot-buy-reminder" />
                    </p>
                  </div>
                </>
              )}
              <div className="mt-1">
                {feature("proof_lock", t("settings.dbot.feature.proofLock"))}
                <p className="text-xs text-muted">
                  {t("settings.dbot.feature.proofLockHint")}{" "}
                  <HelpTip article="settings-channels" anchor="dbot-proof-lock" />
                </p>
              </div>
            </Field>
          )}
          {platform === "whatsapp" && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={s.ignoreExcluded}
                  disabled={!owner}
                  onChange={(e) => setS({ ...s, ignoreExcluded: e.target.checked })}
                />
                {t("settings.dbot.ignoreExcluded")}{" "}
                <HelpTip article="settings-channels" anchor="dbot-wa-extra" />
              </label>
              <Field
                label={t("settings.dbot.notifyTemplate")}
                help={<HelpTip article="settings-channels" anchor="dbot-wa-extra" />}
                hint={t("settings.dbot.notifyTemplateHint")}
              >
                <input
                  className="input"
                  value={s.notifyTemplate}
                  disabled={!owner}
                  placeholder="order_update:ru"
                  onChange={(e) => setS({ ...s, notifyTemplate: e.target.value })}
                />
              </Field>
              {sells && (
                <p className="text-xs text-muted">{t("settings.dbot.nativeCatalogHint")}</p>
              )}
            </>
          )}
          {owner && editable && (
            <div className="flex items-center gap-3">
              <button className="btn-primary" disabled={save.busy}>
                {t("common.save")}
              </button>
              {saved && <span className="text-sm text-ok">{t("settings.saved")}</span>}
            </div>
          )}
          <ErrorBox error={save.error} />
        </form>
      )}
    </Card>
  );
}
