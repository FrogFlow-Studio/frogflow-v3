import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addLesson, saveProduct, touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { applyShopCarry, planShopCarry, type ShopSnapshot, type V3Promo } from "./shop-carry";

const A = "ffffffff-0000-4000-8000-0000000000f6";

let pg: PGlite;
const svc = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("вторая опись переноса", () => {
  it("пустая опись всё равно называет каждую область", () => {
    const empty: ShopSnapshot = {
      openOrders: [],
      stock: [],
      discounts: [],
      promos: [],
      students: [],
      courses: [],
      vip: [],
      broadcasts: [],
      cabinetFiles: [],
      deliveryZones: [],
    };
    const lines = planShopCarry(empty);
    expect(new Set(lines.map((l) => l.area)).size).toBe(10);
    expect(lines.every((l) => l.action === "check")).toBe(true);
    expect(lines.find((l) => l.area === "orders")!.reason).toContain("оплат");
    expect(lines.find((l) => l.area === "broadcasts")!.reason).toContain("очеред");
  });

  it("группа клуба: VIP-бот подключён — ему и писать; ни один бот не админ — проверка", () => {
    const base: ShopSnapshot = {
      openOrders: [],
      stock: [],
      discounts: [],
      promos: [],
      students: [],
      courses: [],
      vip: [],
      broadcasts: [],
      cabinetFiles: [],
      deliveryZones: [],
    };
    const lines = (v: ShopSnapshot["vip"][number]) =>
      planShopCarry({ ...base, vip: [v] })
        .filter((l) => l.area === "vip" && l.action === "check")
        .map((l) => l.reason);
    const withVip = lines({
      chatId: "-100",
      count: 10,
      notInMainBot: 7,
      admins: { main: "not_admin", vip: "admin" },
    });
    expect(withVip).toHaveLength(1);
    expect(withVip[0]).toContain("пришлёт VIP-бот");
    const noAdmin = lines({
      chatId: "-100",
      count: 10,
      notInMainBot: 0,
      admins: { main: "not_admin", vip: "not_admin" },
    });
    expect(noAdmin).toEqual([expect.stringContaining("Ни основной, ни VIP-бот не админ")]);
    expect(
      lines({ chatId: "-100", count: 1, admins: { main: "not_admin", vip: "none" } })[0],
    ).toContain("Основной бот не админ");
    expect(
      lines({ chatId: "-100", count: 1, admins: { main: "unknown", vip: "not_admin" } })[0],
    ).toContain("Не удалось спросить");
    expect(lines({ chatId: "-100", count: 1, admins: { main: "admin", vip: "none" } })).toEqual([]);
  });

  it("участники VIP, писавшие только VIP-боту, — в проверку с числом", () => {
    const snap: ShopSnapshot = {
      openOrders: [],
      stock: [],
      discounts: [],
      promos: [],
      students: [],
      courses: [],
      vip: [{ chatId: "-100", count: 172, notInMainBot: 167 }],
      broadcasts: [],
      cabinetFiles: [],
      deliveryZones: [],
    };
    const vip = planShopCarry(snap).filter((l) => l.area === "vip");
    expect(vip.map((l) => l.action)).toEqual(["carry", "check"]);
    expect(vip[1]!.reason).toContain("167 из 172");
    const all = planShopCarry({ ...snap, vip: [{ chatId: "-100", count: 5, notInMainBot: 0 }] });
    expect(all.filter((l) => l.area === "vip").map((l) => l.action)).toEqual(["carry"]);
  });

  it("склад и VIP переносятся один раз, заказы и рассылки только в отчёте", async () => {
    const saved = await saveProduct(svc(), {
      botId: A,
      title: "Папка",
      kind: "file",
      priceMinor: 10_000,
      description: "синяя",
      trackStock: true,
    });
    if (!saved.ok) throw new Error(saved.code);
    const course = await saveProduct(svc(), {
      botId: A,
      title: "Курс",
      kind: "club",
      priceMinor: 20_000,
      description: "урок",
    });
    if (!course.ok) throw new Error(course.code);
    const lesson = await addLesson(svc(), {
      botId: A,
      productId: course.value,
      title: "Урок",
      position: 1,
    });
    if (!lesson.ok) throw new Error(lesson.code);
    const buyerId = await touchBuyer(svc(), {
      botId: A,
      channel: "telegram",
      externalId: "pupil",
      country: "KZ",
    });
    await pg.query(
      `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
       values ($1, $2, $3, 'club', 'active', 'manual', now(), now() + interval '30 days', 'test')`,
      [A, buyerId, course.value],
    );
    const stranger = await touchBuyer(svc(), {
      botId: A,
      channel: "telegram",
      externalId: "stranger",
      country: "KZ",
    });
    const snap: ShopSnapshot = {
      openOrders: [{ id: "order-v3-1" }],
      stock: [{ productId: saved.value, onHand: 4 }],
      discounts: [{ id: "sale-10" }],
      promos: [],
      students: [
        { buyerId, lessonId: lesson.value },
        { buyerId: stranger, lessonId: lesson.value },
      ],
      courses: [],
      vip: [{ chatId: "-100", count: 12 }],
      broadcasts: [{ id: "bcast-1" }],
      cabinetFiles: [{ id: "file-1" }],
      deliveryZones: [{ name: "Алматы", price: 1500 }],
    };
    const plan = planShopCarry(snap);
    // В v4 зон доставки нет: зона v3 не теряется молча, а уходит в «проверить» (24.9).
    expect(plan.find((l) => l.area === "delivery")).toMatchObject({
      action: "check",
      item: "Алматы: 1500",
    });
    expect(plan.find((l) => l.area === "delivery")!.reason).toContain("доставк");
    expect(plan.find((l) => l.area === "orders")!.action).toBe("check");
    expect(plan.find((l) => l.area === "discounts")!.reason).toContain("ценой");
    expect(plan.find((l) => l.area === "cabinet")!.reason).toContain("хранилищ");
    const first = await applyShopCarry(svc(), A, snap);
    const second = await applyShopCarry(svc(), A, snap);
    const onHand = await pg.query<{ n: number }>("select v4.stock_on_hand($1, $2)::int n", [
      A,
      saved.value,
    ]);
    expect(onHand.rows[0]!.n).toBe(4);
    const moves = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.stock_moves where external_ref = $1",
      [`v3-stock:${saved.value}`],
    );
    expect(moves.rows[0]!.n).toBe(1);
    const progress = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.lesson_progress where bot_id = $1",
      [A],
    );
    expect(progress.rows[0]!.n).toBe(1);
    const vip = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.vip_groups where bot_id = $1",
      [A],
    );
    expect(vip.rows[0]!.n).toBe(1);
    const jobs = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.jobs where bot_id = $1 and kind = 'broadcast'",
      [A],
    );
    expect(jobs.rows[0]!.n).toBe(0);
    expect(first.checks.some((l) => l.area === "orders")).toBe(true);
    expect(first.checks.some((l) => l.reason.includes("доступа"))).toBe(true);
    expect(second.checks.some((l) => l.area === "broadcasts")).toBe(true);
    expect(readFileSync("src/v4/transfer/shop-carry.ts", "utf8")).not.toContain("public.");
  });

  it("живые промокоды v3 переходят с остатком, мёртвые только в отчёте", async () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const promo = (p: Partial<V3Promo> & { code: string }): V3Promo => ({
      id: p.code,
      type: "percent",
      value: 10,
      maxUses: null,
      usedCount: 0,
      validUntil: null,
      isActive: true,
      oncePerBuyer: false,
      ...p,
    });
    const snap: ShopSnapshot = {
      openOrders: [],
      stock: [],
      discounts: [],
      promos: [
        promo({
          code: " spring10 ",
          maxUses: 50,
          usedCount: 12,
          validUntil: "2027-01-01T00:00:00Z",
        }),
        promo({ code: "MINUS500", type: "fixed", value: 500, oncePerBuyer: true }),
        promo({ code: "OFF", isActive: false }),
        promo({ code: "OLD", validUntil: "2026-11-01T00:00:00Z" }),
        promo({ code: "USED", maxUses: 3, usedCount: 3 }),
        promo({ code: "ВЕСНА" }),
        promo({ code: "ЛЕТО 2026" }),
      ],
      students: [],
      courses: [],
      vip: [],
      broadcasts: [],
      cabinetFiles: [],
      deliveryZones: [],
    };
    const plan = planShopCarry(snap, now).filter((l) => l.area === "promos");
    // Кириллический код v3 переходит (102, 24.2); код с пробелом — нет.
    expect(plan.filter((l) => l.action === "carry").map((l) => l.item)).toEqual([
      "SPRING10",
      "MINUS500",
      "ВЕСНА",
    ]);
    expect(plan.find((l) => l.item === "OFF")!.reason).toContain("выключен");
    expect(plan.find((l) => l.item === "OLD")!.reason).toContain("срок");
    expect(plan.find((l) => l.item === "USED")!.reason).toContain("исчерпаны");
    expect(plan.find((l) => l.item === "ЛЕТО 2026")!.reason).toContain("без пробелов");

    const first = await applyShopCarry(svc(), A, snap, now);
    const second = await applyShopCarry(svc(), A, snap, now);
    expect(first.carried).toBe(3);
    expect(second.carried).toBe(0);
    expect(
      second.checks.filter((l) => l.area === "promos" && l.reason.includes("уже есть")),
    ).toHaveLength(3);
    const rows = await pg.query<{
      code: string;
      kind: string;
      value: string;
      currency: string | null;
      max_uses: number | null;
      once_per_buyer: boolean;
      expires_at: Date | null;
    }>(
      "select code, kind, value::text, currency, max_uses, once_per_buyer, expires_at from v4.promo_codes where bot_id = $1 order by code",
      [A],
    );
    expect(rows.rows).toHaveLength(3);
    const [minus, spring, vesna] = rows.rows;
    expect(vesna).toMatchObject({ code: "ВЕСНА", kind: "percent" });
    expect(minus).toMatchObject({
      code: "MINUS500",
      kind: "fixed",
      value: "50000",
      currency: "KZT",
      max_uses: null,
      once_per_buyer: true,
    });
    expect(spring).toMatchObject({
      code: "SPRING10",
      kind: "percent",
      value: "10",
      currency: null,
      max_uses: 38,
      once_per_buyer: false,
    });
    expect(spring!.expires_at!.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("проценты баллов v3 (121)", () => {
  const empty = (): ShopSnapshot => ({
    openOrders: [],
    stock: [],
    discounts: [],
    promos: [],
    students: [],
    courses: [],
    vip: [],
    broadcasts: [],
    cabinetFiles: [],
    deliveryZones: [],
  });
  const rates = async () =>
    (
      await pg.query<{ earn: string; redeem: string }>(
        "select points_earn_pct::text earn, points_redeem_pct::text redeem from v4.shops where bot_id = $1",
        [A],
      )
    ).rows[0]!;

  it("есть в описи — переносятся; нет — проценты v4 не трогаются", async () => {
    await applyShopCarry(svc(), A, { ...empty(), points: { earnPct: 7, redeemPct: 40 } });
    expect(await rates()).toEqual({ earn: "7.00", redeem: "40.00" });
    await applyShopCarry(svc(), A, empty());
    expect(await rates()).toEqual({ earn: "7.00", redeem: "40.00" });
  });
});

describe("составы наборов v3 (122)", () => {
  it("переносятся; составляющей нет в v4 — в «проверить», остальное не мешает", async () => {
    const mk = async (title: string) => {
      const r = await saveProduct(svc(), { botId: A, title, kind: "file", priceMinor: 1000 });
      if (!r.ok) throw new Error(r.code);
      return r.value;
    };
    const kit = await mk("Набор");
    const part = await mk("Свеча");
    const lost = await mk("Набор без составляющей");
    const r = await applyShopCarry(svc(), A, {
      openOrders: [],
      stock: [],
      discounts: [],
      promos: [],
      students: [],
      courses: [],
      vip: [],
      broadcasts: [],
      cabinetFiles: [],
      deliveryZones: [],
      bundles: [
        { productId: kit, parts: [{ productId: part, qty: 2 }] },
        { productId: lost, parts: [{ productId: "00000000-0000-4000-8000-000000000000", qty: 1 }] },
      ],
    });
    const parts = await pg.query<{ qty: number }>(
      "select bi.qty from v4.bundles b join v4.bundle_items bi on bi.bundle_id = b.id where b.product_id = $1",
      [kit],
    );
    expect(parts.rows.map((x) => x.qty)).toEqual([2]);
    expect(r.checks.find((c) => c.area === "bundles")?.item).toBe(lost);
  });
});

describe("заявки воронки v3 (131)", () => {
  it("переносятся с покупателем из того же канала; повтор и пустая — не переносятся", async () => {
    const buyer = await touchBuyer(svc(), {
      botId: A,
      channel: "telegram",
      externalId: "777131",
      country: "KZ",
    });
    const base = {
      openOrders: [],
      stock: [],
      discounts: [],
      promos: [],
      students: [],
      courses: [],
      vip: [],
      broadcasts: [],
      cabinetFiles: [],
      deliveryZones: [],
    };
    const lead = {
      channel: "telegram" as const,
      externalId: "777131",
      stage: "in_progress",
      name: "Айгерим",
      contact: "@aigerim",
      amountMinor: 1_200_000,
      currency: "KZT",
      note: "Хочет набор",
      owner: "manager1",
      createdAt: "2026-12-01T10:00:00.000Z",
      closedAt: null,
    };
    const empty = { ...lead, channel: null, externalId: null, name: "", contact: "" };
    const r = await applyShopCarry(svc(), A, { ...base, leads: [lead, empty] });
    expect(r.checks.find((c) => c.area === "leads")?.item).toBe("1");
    const rows = await pg.query<{ buyer_id: string; stage: string; amount_minor: number }>(
      "select buyer_id, stage, amount_minor from v4.leads where bot_id = $1 and source = 'migration'",
      [A],
    );
    expect(rows.rows).toEqual([{ buyer_id: buyer, stage: "in_progress", amount_minor: 1200000 }]);
    const again = await applyShopCarry(svc(), A, { ...base, leads: [lead] });
    expect(again.checks.find((c) => c.area === "leads")?.item).toBe("1");
  });
});

describe("ограниченные предложения v3 (132)", () => {
  it("акция на товар переносится процентом; на категорию — в «проверить»", async () => {
    const p = await saveProduct(svc(), {
      botId: A,
      title: "Акционный",
      kind: "file",
      priceMinor: 100_000,
    });
    if (!p.ok) throw new Error(p.code);
    const ends = new Date(Date.now() + 86_400_000).toISOString();
    const r = await applyShopCarry(svc(), A, {
      openOrders: [],
      stock: [],
      discounts: [],
      promos: [],
      students: [],
      courses: [],
      vip: [],
      broadcasts: [],
      cabinetFiles: [],
      deliveryZones: [],
      offers: [
        {
          id: "o1",
          productId: p.value,
          categoryId: null,
          percent: 15,
          startsAt: new Date().toISOString(),
          endsAt: ends,
          limit: 5,
          title: null,
        },
        {
          id: "o2",
          productId: "",
          categoryId: "c1",
          percent: 10,
          startsAt: new Date().toISOString(),
          endsAt: ends,
          limit: null,
          title: null,
        },
      ],
    });
    expect(r.checks.find((c) => c.area === "offers")?.item).toBe("1");
    const price = await pg.query<{ p: number }>("select v4.price_minor($1, $2, 'KZT') p", [
      A,
      p.value,
    ]);
    expect(Number(price.rows[0]!.p)).toBe(85_000);
  });
});

describe("«Не напоминать» о подписке v3 (147)", () => {
  it("отказ переносится один раз; чужой покупатель и неизвестный товар — в проверку", async () => {
    const buyer = await touchBuyer(svc(), {
      botId: A,
      channel: "telegram",
      externalId: "147147",
      country: "KZ",
    });
    const p = await pg.query<{ id: string }>(
      "select v4.save_product(p_bot_id => $1, p_title => 'Подписка 147', p_kind => 'file', p_price_minor => 1000) id",
      [A],
    );
    const productId = p.rows[0]!.id;
    const base: ShopSnapshot = {
      openOrders: [],
      stock: [],
      discounts: [],
      promos: [],
      students: [],
      courses: [],
      vip: [],
      broadcasts: [],
      cabinetFiles: [],
      deliveryZones: [],
    };
    const snap: ShopSnapshot = {
      ...base,
      renewOff: [
        { channel: "telegram", externalId: "147147", productId },
        { channel: "telegram", externalId: "nobody147", productId },
        {
          channel: "telegram",
          externalId: "147147",
          productId: "00000000-0000-4000-8000-000000000147",
        },
      ],
    };
    const r = await applyShopCarry(svc(), A, snap);
    expect(r.checks.find((c) => c.area === "renewals" && c.item === "2")).toBeTruthy();
    await applyShopCarry(svc(), A, snap);
    const rows = await pg.query<{ buyer_id: string; product_id: string }>(
      "select buyer_id, product_id from v4.renew_off where bot_id = $1",
      [A],
    );
    expect(rows.rows).toEqual([{ buyer_id: buyer, product_id: productId }]);
  });
});

describe("дни рождения v3 (143)", () => {
  it("настройка и дни покупателей переносятся; уже заданный день и чужой покупатель — нет", async () => {
    const known = await touchBuyer(svc(), {
      botId: A,
      channel: "instagram",
      externalId: "ig143",
      country: "KZ",
    });
    const set = await touchBuyer(svc(), {
      botId: A,
      channel: "telegram",
      externalId: "143143",
      country: "KZ",
    });
    await pg.query("update v4.buyers set birthday = '01-01' where id = $1", [set]);
    const base: ShopSnapshot = {
      openOrders: [],
      stock: [],
      discounts: [],
      promos: [],
      students: [],
      courses: [],
      vip: [],
      broadcasts: [],
      cabinetFiles: [],
      deliveryZones: [],
    };
    const r = await applyShopCarry(svc(), A, {
      ...base,
      birthdayGreeting: { enabled: true, text: "{name}, с праздником!", promo: "BD" },
      similar: { enabled: true, days: 10, text: "{name}, ещё пригодится:" },
      birthdays: [
        { channel: "instagram", externalId: "ig143", day: "05-20" },
        { channel: "telegram", externalId: "143143", day: "06-06" },
        { channel: "telegram", externalId: "nobody", day: "07-07" },
      ],
    });
    expect(r.checks.find((c) => c.area === "birthdays")?.item).toBe("2");
    const rows = await pg.query<{ id: string; birthday: string }>(
      "select id, birthday from v4.buyers where id = any($1::uuid[]) order by birthday",
      [[known, set]],
    );
    expect(rows.rows).toEqual([
      { id: set, birthday: "01-01" },
      { id: known, birthday: "05-20" },
    ]);
    const g = await pg.query<{ enabled: boolean; promo: string }>(
      "select enabled, promo from v4.birthday_greeting where bot_id = $1",
      [A],
    );
    expect(g.rows).toEqual([{ enabled: true, promo: "BD" }]);
    // «Похожие материалы» (145) — настройка целиком, со включением.
    const sm = await pg.query<{ enabled: boolean; days: number; text: string }>(
      "select enabled, days, text from v4.similar_materials where bot_id = $1",
      [A],
    );
    expect(sm.rows).toEqual([{ enabled: true, days: 10, text: "{name}, ещё пригодится:" }]);
    expect(r.checks.find((c) => c.area === "similar")).toBeUndefined();
  });
});

describe("дни напоминаний VIP v3 → клубы (164)", () => {
  const empty = (): ShopSnapshot => ({
    openOrders: [],
    stock: [],
    discounts: [],
    promos: [],
    students: [],
    courses: [],
    vip: [],
    broadcasts: [],
    cabinetFiles: [],
    deliveryZones: [],
  });
  const days = async () =>
    (
      await pg.query<{ f: number; s: number | null }>(
        "select club_warn_days f, club_warn_days_2 s from v4.shops where bot_id = $1",
        [A],
      )
    ).rows[0]!;

  it("есть в описи — переносятся; нет — дни v4 не трогаются", async () => {
    const r = await applyShopCarry(svc(), A, { ...empty(), clubWarn: { first: 6, second: 2 } });
    expect(await days()).toEqual({ f: 6, s: 2 });
    expect(r.checks.filter((c) => c.reason.includes("продлении клуба"))).toEqual([]);
    await applyShopCarry(svc(), A, empty());
    expect(await days()).toEqual({ f: 6, s: 2 });
  });

  it("«Все языки ×N» v3 (delivery_lang_timing = before) включает кнопку в v4 (165)", async () => {
    const offer = async () =>
      (
        await pg.query<{ v: boolean }>("select all_langs_offer v from v4.shops where bot_id = $1", [
          A,
        ])
      ).rows[0]!.v;
    await applyShopCarry(svc(), A, empty());
    expect(await offer()).toBe(false);
    const r = await applyShopCarry(svc(), A, { ...empty(), allLangsOffer: true });
    expect(await offer()).toBe(true);
    expect(r.checks.filter((c) => c.item === "all_langs")).toEqual([]);
  });

  it("приписка к выдаче v3 (delivery_email_note) переносится; длинная — в проверку (168)", async () => {
    const note = async () =>
      (
        await pg.query<{ v: string | null }>(
          "select delivery_note v from v4.shops where bot_id = $1",
          [A],
        )
      ).rows[0]!.v;
    const r = await applyShopCarry(svc(), A, {
      ...empty(),
      deliveryNote: "Повтор — платно.\n\nСпасибо!",
    });
    expect(await note()).toBe("Повтор — платно.\n\nСпасибо!");
    expect(r.checks.filter((c) => c.item === "delivery_note")).toEqual([]);
    const bad = await applyShopCarry(svc(), A, { ...empty(), deliveryNote: "x".repeat(1001) });
    expect(bad.checks.filter((c) => c.item === "delivery_note")).toHaveLength(1);
    expect(await note()).toBe("Повтор — платно.\n\nСпасибо!");
  });

  it("знак на PDF v3 (delivery.pdf_watermark) переносится (169)", async () => {
    const on = async () =>
      (
        await pg.query<{ v: boolean }>("select pdf_watermark v from v4.shops where bot_id = $1", [
          A,
        ])
      ).rows[0]!.v;
    expect(await on()).toBe(false);
    await applyShopCarry(svc(), A, empty());
    expect(await on()).toBe(false);
    await applyShopCarry(svc(), A, { ...empty(), pdfWatermark: true });
    expect(await on()).toBe(true);
  });

  it("«чек получен — кто проверит» v3 (proof_eta, proof_checker) переносится (171)", async () => {
    const eta = async () =>
      (
        await pg.query<{ eta: boolean; who: string | null }>(
          "select proof_eta eta, proof_checker who from v4.shops where bot_id = $1",
          [A],
        )
      ).rows[0]!;
    await applyShopCarry(svc(), A, empty());
    expect(await eta()).toEqual({ eta: false, who: null });
    const r = await applyShopCarry(svc(), A, { ...empty(), proofEta: { checker: "Айс" } });
    expect(await eta()).toEqual({ eta: true, who: "Айс" });
    expect(r.checks.filter((c) => c.item === "proof_eta")).toEqual([]);
    const long = await applyShopCarry(svc(), A, {
      ...empty(),
      proofEta: { checker: "x".repeat(41) },
    });
    expect(await eta()).toEqual({ eta: true, who: null });
    expect(long.checks.filter((c) => c.item === "proof_eta")).toHaveLength(1);
  });

  it("уроки сообщением боту v3 (lessons_by_bot) включаются; в проверке — только ссылкой (172)", async () => {
    const on = async () =>
      (
        await pg.query<{ on: boolean }>(
          'select lessons_by_bot as "on" from v4.shops where bot_id = $1',
          [A],
        )
      ).rows[0]!.on;
    const off = await applyShopCarry(svc(), A, empty());
    expect(await on()).toBe(false);
    expect(off.checks.filter((c) => c.item === "lessons_by_bot")).toEqual([]);
    const r = await applyShopCarry(svc(), A, { ...empty(), lessonsByBot: true });
    expect(await on()).toBe(true);
    expect(r.checks.filter((c) => c.item === "lessons_by_bot")).toHaveLength(1);
  });

  it("ссылка «Связаться» v3 (admin_contact_link) переносится; длинная — в проверку (167)", async () => {
    const link = async () =>
      (
        await pg.query<{ v: string | null }>(
          "select contact_link v from v4.shops where bot_id = $1",
          [A],
        )
      ).rows[0]!.v;
    const r = await applyShopCarry(svc(), A, { ...empty(), contactLink: "https://t.me/frog_help" });
    expect(await link()).toBe("https://t.me/frog_help");
    expect(r.checks.filter((c) => c.item === "contact_link")).toEqual([]);
    const bad = await applyShopCarry(svc(), A, { ...empty(), contactLink: "x".repeat(201) });
    expect(bad.checks.filter((c) => c.item === "contact_link")).toHaveLength(1);
    expect(await link()).toBe("https://t.me/frog_help");
  });
});
