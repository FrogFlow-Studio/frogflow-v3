import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { UserError } from "@/core/i18n/user-error";

/**
 * Админка продавца: поиск по админке и покупатели.
 * Каждая серверная функция начинается с гварда (requireAdmin…): контекст
 * арендатора берётся из сессии, подключение к базе — под его ролью.
 */

const admin = async () => (await import("@/app/auth/guards.server")).requireAdmin();

/** Изменения — менеджеру и владельцу; настройки, оплата, модули, команда — только владельцу (core/auth/roles). */
const adminWrite = async () =>
  (await import("@/app/auth/guards.server")).requireAdminRole("manager");

/** Разделы бухгалтера (guards.server requireAdminFinance): ответ без контактов, если это он. */
const finance = async () => (await import("@/app/auth/guards.server")).requireAdminFinance();

/** Поиск по админке (⌘K): заказы, товары и покупатели по одной строке (core/search/admin-search). */
export const adminSearchFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ q: z.string().trim().min(1).max(100) }).parse(d))
  .handler(async ({ data }) => {
    const { ctx, accountant } = await finance();
    const { adminSearch } = await import("@/core/search/admin-search");
    return adminSearch(ctx, data.q, accountant);
  });

/* ── покупатели ──────────────────────────────────────────────────── */

/** Покупатели магазина с поиском (имя, телефон, username). */
export const customersFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ q: z.string().optional() }).parse(d ?? {}))
  .handler(async ({ data }) => {
    const ctx = await admin();
    return (await import("@/core/orders/admin")).listCustomers(ctx, data.q);
  });

/** Страница «Покупатели»: до 200 самых новых под поиск и сколько подошло всего. */
export const customersPageFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ q: z.string().max(200).optional() }).parse(d ?? {}))
  .handler(async ({ data }) => {
    const ctx = await admin();
    return (await import("@/core/orders/admin")).searchCustomers(ctx, data.q);
  });

/**
 * Чёрный список целиком — и те, кого нет среди покупателей (блок из v1).
 * Модуль выключен — пусто: тогда блок и не действует (customers.isBlocked).
 */
export const blockedListFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await admin();
  if (!ctx.tenant.modules.blocked) return [];
  return (await import("@/core/orders/admin")).listBlocked(ctx);
});

/** Карточка покупателя: профиль, заказы, обращения, заявки, чат, теги и заметка продавца. */
export const customerCardFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ key: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await admin();
    const { customerCard, knownTags } = await import("@/core/customers/card");
    const [card, tags] = await Promise.all([customerCard(ctx, data.key), knownTags(ctx)]);
    if (!card) throw new UserError("err.customer.notFound", "Покупатель не найден.");
    return { card, tags };
  });

/** Теги и заметка продавца о покупателе (слиянием в bot_users.metadata). */
export const saveCustomerNoteFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        key: z.string().min(1).max(200),
        tags: z.array(z.string().max(100)).max(50),
        note: z.string().max(4000),
        // Версия заметки из последнего чтения (null — заметки не было); идёт в условие записи.
        version: z.string().datetime({ offset: true }).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminWrite();
    const { setSellerNote } = await import("@/core/customers/card");
    const r = await setSellerNote(
      ctx,
      data.key,
      { tags: data.tags, note: data.note },
      data.version,
    );
    if (!r) throw new UserError("err.customer.notFound", "Покупатель не найден.");
    // saved: false — заметку успели изменить; в ответе актуальная, форма показывает её и просит проверить.
    return r;
  });

/** «Это тот же человек»: ручная связь двух профилей покупателя (core/customers/identity). */
export const linkCustomerFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ key: z.string().min(1).max(200), other: z.string().min(1).max(200) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminWrite();
    const { linkProfiles } = await import("@/core/customers/identity");
    if (!(await linkProfiles(ctx, data.key, data.other)))
      throw new UserError("err.customer.notFound", "Покупатель не найден.");
    return { ok: true };
  });

/** Разъединить двух покупателей, ошибочно склеенных в одну карточку. */
export const unlinkCustomerFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ key: z.string().min(1).max(200), other: z.string().min(1).max(200) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminWrite();
    const { unlinkProfiles } = await import("@/core/customers/identity");
    await unlinkProfiles(ctx, data.key, data.other);
    return { ok: true };
  });

/** День рождения покупателя из карточки (core/funnel/birthday); пусто — убрать. */
export const saveCustomerBirthdayFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ key: z.string().min(1).max(200), birthday: z.string().max(20) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminWrite();
    const { parseBirthday, setCustomerBirthday } = await import("@/core/funnel/birthday");
    const day = data.birthday.trim() ? parseBirthday(data.birthday) : null;
    if (data.birthday.trim() && !day)
      throw new UserError("err.customer.badBirthday", "Не разобрал дату — например 15.03");
    const { getCustomer } = await import("@/core/customers/customers");
    const c = await getCustomer(ctx, data.key);
    if (!c) throw new UserError("err.customer.notFound", "Покупатель не найден.");
    await setCustomerBirthday(ctx, c, day);
    return { birthday: day };
  });

/** Страны оплаты магазина — для смены страны покупателя в карточке. */
export const customerCountriesFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await admin();
  const { listActivePaymentMethods } = await import("@/core/orders/order-model");
  return (await listActivePaymentMethods(ctx)).map((m) => ({
    code: m.country_code,
    name: m.country_name,
  }));
});

/** Сменить страну покупателя (выбрал не ту в боте): цены и оплата пойдут по новой. */
export const saveCustomerCountryFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ key: z.string().min(1).max(200), code: z.string().min(1).max(10) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminWrite();
    const { listActivePaymentMethods } = await import("@/core/orders/order-model");
    const method = (await listActivePaymentMethods(ctx)).find((m) => m.country_code === data.code);
    if (!method)
      throw new UserError("err.customer.badCountry", "Такой страны нет среди способов оплаты.");
    const { getCustomer, setCustomerCountry } = await import("@/core/customers/customers");
    const c = await getCustomer(ctx, data.key);
    if (!c) throw new UserError("err.customer.notFound", "Покупатель не найден.");
    await setCustomerCountry(ctx, c, { code: method.country_code, name: method.country_name });
    return { code: method.country_code, name: method.country_name };
  });

/** Заблокировать или разблокировать покупателя в боте. */
export const setBlockedFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        telegramId: z.number().int(),
        blocked: z.boolean(),
        username: z.string().nullable().optional(),
        firstName: z.string().nullable().optional(),
        reason: z.string().max(200).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { requireAdminModule } = await import("@/app/auth/guards.server");
    const ctx = await requireAdminModule("blocked", "manager");
    await (
      await import("@/core/orders/admin")
    ).setBlocked(ctx, data.telegramId, data.blocked, data);
    return { ok: true };
  });
