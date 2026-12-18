import type { Tenant } from "@/core/tenant/types";
import {
  cronProbe,
  INBOUND_ACTIVE_MIN,
  inboundProbe,
  platformKey,
  rateProbe,
  ZERNIO_BILLING_WINDOW_MS,
  zernioBillingProbe,
  zernioWebhookProbe,
  type HealthProbe,
} from "./health-alerts";
import { serverFailure } from "@/lib/server-failure";
import { pricelistMode } from "@/core/consultant/pricelist/mode";
import {
  effectiveRateSource,
  parseStoredRate,
  RATE_ALERT_AFTER_HOURS,
} from "@/core/consultant/pricelist/rate";
import { VTB_LAST_ERROR_KEY, VTB_RATE_KEY } from "@/core/consultant/pricelist/rate.server";
import { zernioTwins } from "@/core/tenant/zernio-accounts";

/**
 * Проверки платформы для оповещений оператору (крон health, раз в 15
 * минут): кроны — по последнему запуску (cron-status), вебхук Zernio v2 —
 * чтением его записи, аккаунты Instagram/WhatsApp клиентов v2 — по снимку в
 * настройках (его обновляет сверка с Zernio в том же кроне). Раньше всё это
 * было видно только на страницах панели или продавцу.
 */
export type PlatformReadings = {
  crons: Parameters<typeof cronProbe>[0][];
  /** null — ни у одного клиента v2 нет Zernio: вебхук не проверяем. */
  zernioWebhook: { ok: boolean; action: string; error?: string } | null;
  tenants: readonly Pick<Tenant, "id" | "name" | "settings" | "archived">[];
  cronTitles: Map<string, string>;
  /** Входящие Zernio по клиентам v2 с аккаунтами (inboundReadings). */
  inbound?: InboundReading[];
  /** Курс рубля консультантов по прайсу (rateReadings). */
  rates?: RateReading[];
  /**
   * Свежий отказ Zernio 402 «нужна оплата» (billingReading). Нет поля или
   * null — Zernio не используют или журнал не прочитан: пробы нет.
   */
  zernioBilling?: { lastPaymentRequired: string | null } | null;
  now?: number;
};

const PLATFORM_NAME: Record<string, string> = { instagram: "Instagram", whatsapp: "WhatsApp" };

export function platformProbes(r: PlatformReadings): {
  probes: HealthProbe[];
  labels: Map<string, string>;
} {
  const probes: HealthProbe[] = [];
  const labels = new Map<string, string>();
  for (const c of r.crons) {
    const p = cronProbe(c);
    if (!p) continue;
    probes.push(p);
    labels.set(p.bot_id, r.cronTitles.get(c.job) ?? c.job);
  }
  if (r.zernioWebhook) probes.push(zernioWebhookProbe(r.zernioWebhook));
  if (r.zernioBilling) {
    const p = zernioBillingProbe({ ...r.zernioBilling, now: r.now ?? Date.now() });
    probes.push(p);
    labels.set(p.bot_id, "Оплата Zernio");
  }
  for (const t of r.tenants) {
    if (t.settings.served_by !== "v2" || t.archived) continue;
    for (const a of t.settings.zernio?.accounts ?? []) {
      if (!a.id) continue;
      const key = platformKey({ kind: "account", botId: t.id, accountId: a.id });
      probes.push({ bot_id: key, ok: !a.expired, error: a.expired ? "аккаунт отвязан" : null });
      const who = a.username ? `@${a.username}` : a.name || a.id;
      labels.set(key, `${PLATFORM_NAME[a.platform] ?? a.platform} ${who} клиента «${t.name}»`);
    }
    // Два живых подключения одной страницы — сбой; одно — проба «в порядке»,
    // чтобы после сообщения о сбое пришло и «снова одно подключение».
    const accounts = t.settings.zernio?.accounts ?? [];
    const twins = zernioTwins(accounts);
    const handles = new Map<string, { platform: string; username: string }>();
    for (const a of accounts)
      if (a.id && !a.expired && a.username?.trim())
        handles.set(`${a.platform}:${a.username.trim().toLowerCase()}`, {
          platform: a.platform,
          username: a.username.trim(),
        });
    for (const h of handles.values()) {
      const key = platformKey({ kind: "twin", botId: t.id, ...h });
      const twin = twins.find(
        (w) => w.platform === h.platform && w.username.toLowerCase() === h.username.toLowerCase(),
      );
      probes.push({ bot_id: key, ok: !twin, error: twin ? `id ${twin.ids.join(", ")}` : null });
      labels.set(
        key,
        `${PLATFORM_NAME[h.platform] ?? h.platform} @${h.username} клиента «${t.name}»`,
      );
    }
  }
  const names = new Map(r.tenants.map((t) => [t.id, t.name]));
  for (const i of r.inbound ?? []) {
    const p = inboundProbe({ ...i, now: r.now ?? Date.now() });
    if (!p) continue;
    probes.push(p);
    labels.set(p.bot_id, `Клиент «${names.get(i.botId) ?? i.botId}»`);
  }
  for (const r0 of r.rates ?? []) {
    const p = rateProbe({
      ...r0,
      alertAfterHours: RATE_ALERT_AFTER_HOURS,
      now: r.now ?? Date.now(),
    });
    probes.push(p);
    labels.set(p.bot_id, `Консультант клиента «${names.get(r0.botId) ?? r0.botId}»`);
  }
  return { probes, labels };
}

export type RateReading = { botId: string; updatedAt: string | null; lastError: string | null };

/** Строки app_settings клиента → когда обновился курс и чем кончилась последняя попытка. */
export function rateReading(
  botId: string,
  rows: Array<{ key: string; value: string | null }>,
): RateReading {
  const raw = rows.find((x) => x.key === VTB_RATE_KEY)?.value;
  const rate = parseStoredRate(raw);
  let lastError: string | null = null;
  try {
    const log = JSON.parse(rows.find((x) => x.key === VTB_LAST_ERROR_KEY)?.value ?? "") as {
      ok?: boolean;
      attempts?: unknown;
    };
    if (log && log.ok === false && Array.isArray(log.attempts) && log.attempts.length)
      lastError = log.attempts.map(String).join("; ");
  } catch {
    // журнала нет или он битый — причина просто не указывается
  }
  return { botId, updatedAt: rate?.updatedAt ?? null, lastError };
}

/** Чей курс проверять: консультант по прайсу включён и курс не вручную (его крон не обновляет). */
export function rateTenantIds(tenants: readonly Pick<Tenant, "id" | "settings">[]): string[] {
  return tenants
    .filter(
      (t) => pricelistMode(t) && effectiveRateSource(t.settings.consultant_pricelist) !== "manual",
    )
    .map((t) => t.id);
}

/**
 * Курс рубля у клиентов v2 с консультантом по прайсу, кроме курса вручную
 * (его крон не обновляет). serviceDb: крон по всем клиентам. Сбой чтения —
 * исключение: «не прочитали» не равно «курса нет».
 */
export async function rateReadings(
  tenants: readonly Pick<Tenant, "id" | "settings">[],
): Promise<RateReading[]> {
  const ids = rateTenantIds(tenants);
  const { serviceDb } = await import("@/core/db/client.server");
  const db = serviceDb();
  const out: RateReading[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    // Две строки на клиента, кусок — не больше 400 строк: в предел ответа влезает.
    const { data, error } = await db
      .from("app_settings")
      .select("bot_id, key, value")
      .in("bot_id", chunk)
      .in("key", [VTB_RATE_KEY, VTB_LAST_ERROR_KEY]);
    if (error) throw serverFailure(`app_settings: ${error.message}`);
    const rows = (data ?? []) as Array<{ bot_id: string; key: string; value: string | null }>;
    for (const id of chunk)
      out.push(
        rateReading(
          id,
          rows.filter((x) => x.bot_id === id),
        ),
      );
  }
  return out;
}

/** Исходящие у Zernio — другие события: message.received — всегда входящее. */
const INCOMING = "message.received";
const INBOUND_DAY_MS = 24 * 60 * 60 * 1000;

/** Входящие клиента: последнее и сколько их было за неделю до него. */
export type InboundReading = { botId: string; last: string | null; weekBefore: number };

/**
 * Последнее входящее в Zernio и сколько их было за неделю до него —
 * у клиентов v2 с аккаунтами Instagram/WhatsApp (журнал zernio_logs, serviceDb:
 * крон по всем клиентам). Сбой чтения у клиента — в `failed`, остальные
 * клиенты проверяются: «не прочитали» не равно «тишина», и чужой сбой не
 * прячет тишину у BOVI.
 */
export async function inboundReadings(
  tenants: readonly Pick<Tenant, "id" | "settings">[],
): Promise<{ readings: InboundReading[]; failed: string[] }> {
  const { serviceDb } = await import("@/core/db/client.server");
  const db = serviceDb();
  const readings: InboundReading[] = [];
  const failed: string[] = [];
  for (const t of tenants) {
    if (!(t.settings.zernio?.accounts ?? []).some((a) => a.id && !a.expired)) continue;
    try {
      readings.push(await inboundReading(db, t.id));
    } catch (e) {
      console.warn(
        "[platform-alerts] входящие не прочитаны",
        t.id,
        e instanceof Error ? e.message : e,
      );
      failed.push(t.id);
    }
  }
  return { readings, failed };
}

async function inboundReading(
  db: ReturnType<typeof import("@/core/db/client.server").serviceDb>,
  botId: string,
): Promise<InboundReading> {
  const lastQ = await db
    .from("zernio_logs")
    .select("created_at")
    .eq("bot_id", botId)
    .eq("status", "processed")
    .eq("event_type", INCOMING)
    // Нужна только дата самого свежего: при равных created_at неважно, какая
    // строка. Без хвоста по id запрос идёт по индексу (bot_id, status,
    // created_at) за миллисекунды; фильтр по payload читал бы весь журнал (8 с).
    .order("created_at", { ascending: false })
    .limit(1);
  if (lastQ.error) throw serverFailure(`zernio_logs: ${lastQ.error.message}`);
  const last = (lastQ.data?.[0]?.created_at as string | undefined) ?? null;
  if (!last) return { botId, last: null, weekBefore: 0 };
  // Неделя до последнего входящего, а не до «сейчас»: после недели тишины
  // клиент не должен стать «тихим по природе» и закрыть сбой сам. Пробе нужно
  // только «набралось ли INBOUND_ACTIVE_MIN»: столько строк и читаем. Точный
  // count у AATeach перебирал ~20 тыс. строк журнала (до 5 с на холодную) и
  // падал по тайм-ауту, а с ним пропадала и проба BOVI (12.10).
  const weekQ = await db
    .from("zernio_logs")
    .select("created_at")
    .eq("bot_id", botId)
    .eq("status", "processed")
    .eq("event_type", INCOMING)
    .gte("created_at", new Date(Date.parse(last) - 7 * INBOUND_DAY_MS).toISOString())
    .lte("created_at", last)
    .order("created_at", { ascending: false })
    .limit(INBOUND_ACTIVE_MIN);
  if (weekQ.error) throw serverFailure(`zernio_logs: ${weekQ.error.message}`);
  return { botId, last, weekBefore: weekQ.data?.length ?? 0 };
}

/**
 * Самый свежий отказ Zernio 402 PAYMENT_REQUIRED за ZERNIO_BILLING_WINDOW_MS
 * у клиентов v2 с аккаунтами (журнал zernio_logs, serviceDb). Аккаунт Zernio
 * у платформы один, поэтому хватает первой найденной строки. Запрос по
 * клиенту идёт по индексу (bot_id, status, created_at): сбойных строк за
 * полчаса единицы, текст ошибки сверяется только у них. Любой сбой чтения —
 * исключение: «не прочитали» не равно «всё оплачено».
 */
export async function billingReading(
  tenants: readonly Pick<Tenant, "id" | "settings">[],
  now: number,
): Promise<{ lastPaymentRequired: string | null }> {
  const { serviceDb } = await import("@/core/db/client.server");
  const db = serviceDb();
  const since = new Date(now - ZERNIO_BILLING_WINDOW_MS).toISOString();
  for (const t of tenants) {
    if (!(t.settings.zernio?.accounts ?? []).some((a) => a.id && !a.expired)) continue;
    const q = await db
      .from("zernio_logs")
      .select("created_at")
      .eq("bot_id", t.id)
      .eq("status", "failed")
      .gte("created_at", since)
      .ilike("error_message", "%PAYMENT_REQUIRED%")
      .order("created_at", { ascending: false })
      .limit(1);
    if (q.error) throw serverFailure(`zernio_logs: ${q.error.message}`);
    const at = (q.data?.[0]?.created_at as string | undefined) ?? null;
    if (at) return { lastPaymentRequired: at };
  }
  return { lastPaymentRequired: null };
}

/**
 * Ключи проб, которые в этот прогон не прочитаны: их состояние сбоя
 * переносится как было, а не сбрасывается (stepHealthAlerts, keep).
 * inbound null — входящие не прочитаны ни у кого; rates false — курс тоже.
 */
export function unreadKeys(r: {
  inbound: { failed: string[] } | null;
  rates: boolean;
  /** false — журнал оплаты Zernio не прочитан; по умолчанию прочитан. */
  billing?: boolean;
}): (key: string) => boolean {
  const failed = new Set((r.inbound?.failed ?? []).map((id) => `inbound:${id}`));
  return (key) =>
    (r.inbound === null && key.startsWith("inbound:")) ||
    failed.has(key) ||
    (!r.rates && key.startsWith("rate:")) ||
    (r.billing === false && key === platformKey({ kind: "zernio_billing" }));
}

/** Прогон из крона health: читает всё свежим и шлёт оператору переходы. */
export async function runPlatformAlerts(): Promise<unknown> {
  try {
    const { tenantDirectory } = await import("@/core/tenant/resolve.server");
    const { CRON_JOBS, listCronStatus } = await import("./cron-status.server");
    const tenants = (await tenantDirectory(true)).filter(
      (t) => t.settings.served_by === "v2" && !t.archived,
    );
    const zernioInUse = tenants.some(
      (t) => t.settings.zernio?.profile_id || t.settings.zernio?.account_ids?.length,
    );
    // Сбой проверки вебхука не роняет пробы кронов и аккаунтов; сам он — сбой пробы.
    const zernioWebhook = zernioInUse
      ? await (
          await import("@/channels/zernio/connect.server")
        )
          .v2WebhookStatus()
          .catch((e: unknown) => ({
            ok: false,
            action: "check",
            error: `вебхук v2 не проверен: ${e instanceof Error ? e.message : String(e)}`,
          }))
      : null;
    const now = Date.now();
    // Сбой чтения журнала не роняет остальные пробы; непрочитанное не
    // считается ни сбоем, ни «в порядке» — его состояние переносится (keep).
    const inbound = await inboundReadings(tenants).catch((e: unknown) => {
      console.warn("[platform-alerts] входящие не прочитаны", e instanceof Error ? e.message : e);
      return null;
    });
    const rates = await rateReadings(tenants).catch((e: unknown) => {
      console.warn("[platform-alerts] курс не прочитан", e instanceof Error ? e.message : e);
      return null;
    });
    const zernioBilling = zernioInUse
      ? await billingReading(tenants, now).catch((e: unknown) => {
          console.warn(
            "[platform-alerts] оплата Zernio не прочитана",
            e instanceof Error ? e.message : e,
          );
          return null;
        })
      : null;
    const { probes, labels } = platformProbes({
      crons: await listCronStatus(),
      zernioWebhook,
      tenants,
      cronTitles: new Map(CRON_JOBS.map((j) => [j.job, j.title])),
      inbound: inbound?.readings ?? [],
      rates: rates ?? [],
      zernioBilling,
      now,
    });
    const keep = unreadKeys({
      inbound,
      rates: rates !== null,
      billing: !zernioInUse || zernioBilling !== null,
    });
    const { processPlatformAlerts } = await import("./health-alerts.server");
    return await processPlatformAlerts(probes, labels, undefined, keep);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
