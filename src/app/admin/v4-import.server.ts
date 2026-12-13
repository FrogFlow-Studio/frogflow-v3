/**
 * Каталог магазина v4 файлом (Excel/CSV) и из Google Таблицы (вопрос 18, 152).
 * Разбор файла, сопоставление строк с товарами (id → артикул → название) и
 * правила таблицы (не затирать ручные правки, скрывать пропавшие только по
 * согласию, не создавать заново удалённое) — тот же код, что у v3
 * (core/catalog/import, sheet). Запись — v4.import_product, один товар одной
 * транзакцией. id товаров v4 те же, что в v3, поэтому артикулы
 * (settings.catalog_skus) и память таблицы (catalog_sheet_state) после переезда
 * продолжают работать. Сравнение полей ведётся в тех же именах, что у v3
 * (name, price, …), — отпечатки, записанные v3, остаются годными.
 *
 * Категория (153) — по названию, недостающая создаётся на верхнем уровне, как у
 * v3. Чего в v4 нет и что файл поэтому не меняет: ссылки на материал (у v4 файлы
 * загружаются в карточке) и порядок. Такие колонки не молча теряются —
 * предпросмотр и итог называют их.
 */
import { getSetting, trySetSetting } from "@/core/settings/settings";
import { patchTenantSettings, type TenantContext } from "@/core/tenant/resolve.server";
import {
  MAX_IMPORT_ROWS,
  parseCatalogCsv,
  planImport,
  type ImportField,
  type PlanMatch,
  type ProductDraft,
} from "@/core/catalog/import";
import {
  MAX_CATALOG_SKUS,
  IMPORT_DB_BUDGET_MS,
  IMPORT_TOTAL_BUDGET_MS,
  patchOf,
  type ImportPreview,
  type ImportResult,
} from "@/core/catalog/import.server";
import { storeImportPhoto } from "@/core/catalog/import-photo.server";
import {
  decideField,
  nameKey,
  parseSheetState,
  planHide,
  valueHash,
  SHEET_STATE_KEY,
  type SheetConfig,
  type SheetState,
} from "@/core/catalog/sheet";
import type { SheetEngine, SheetRun, SheetSyncOk } from "@/core/catalog/sheet.server";
import { V4RefusalError, v4DbOf, type V4Db } from "@/v4/core/db";
import { setCurrencyPrice, setProductPhotos } from "@/v4/seller/media-rates";
import { ensureCategory, listCategories, setProductCategories } from "@/v4/core/categories";

type Ctx = Pick<TenantContext, "db" | "tenant">;

/** Колонки, которые у v4 файлом не меняются. */
export const V4_IGNORED_FIELDS: readonly ImportField[] = ["fileUrl", "fileUrlKz", "sortOrder"];

/** Поля v3-имён, которые v4 умеет записать (patchOf отдаёт их в этих именах). */
const V4_COLS = [
  "name",
  "price",
  "currency",
  "description",
  "keywords",
  "is_active",
  "stock_quantity",
  "fulfillment_kind",
  "category_ids",
] as const;
type V4Col = (typeof V4_COLS)[number];

export type V4CatalogRow = {
  id: string;
  title: string;
  kind: string;
  status: string;
  priceMinor: number;
  description: string;
  keywords: string;
  physical: boolean;
  trackStock: boolean;
  onHand: number | null;
  photos: number;
  categoryIds: string[];
};

export async function v4CatalogIndex(
  db: V4Db,
  botId: string,
): Promise<{ currency: string; products: V4CatalogRow[] }> {
  const raw = (await db.call("catalog_index", { p_bot_id: botId }))[0]?.catalog_index as
    { currency?: string | null; products?: Array<Record<string, unknown>> } | null | undefined;
  const products = (raw?.products ?? []).map((r) => ({
    id: String(r.id),
    title: String(r.title ?? ""),
    kind: String(r.kind ?? "file"),
    status: String(r.status ?? "active"),
    priceMinor: Number(r.price_minor ?? 0),
    description: String(r.description ?? ""),
    keywords: String(r.keywords ?? ""),
    physical: r.physical === true,
    trackStock: r.track_stock === true,
    onHand: r.on_hand == null ? null : Number(r.on_hand),
    photos: Number(r.photos ?? 0),
    categoryIds: Array.isArray(r.category_ids) ? (r.category_ids as unknown[]).map(String) : [],
  }));
  return { currency: String(raw?.currency ?? "KZT").toUpperCase(), products };
}

/** Текущее значение товара в именах v3 — для сравнения с таблицей и отпечатков. */
export function currentOf(p: V4CatalogRow, currency: string): Record<V4Col, unknown> {
  return {
    name: p.title,
    price: p.priceMinor / 100,
    currency,
    description: p.description,
    keywords: p.keywords,
    is_active: p.status === "active",
    stock_quantity: p.trackStock ? p.onHand : null,
    fulfillment_kind: p.physical ? "physical" : "digital",
    category_ids: p.categoryIds,
  };
}

/** Ключевые слова строкой «a, b; c» → массив без повторов. */
export function keywordsOf(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const w = part.trim().slice(0, 60);
    if (w && !out.some((x) => x.toLowerCase() === w.toLowerCase())) out.push(w);
  }
  return out.slice(0, 30);
}

export type V4Write = {
  title: string | null;
  priceMinor: number | null;
  /** Цена в чужой валюте: идёт в цены по валютам, базовая не меняется. */
  foreign: { currency: string; amountMinor: number } | null;
  description: string | null;
  keywords: string[] | null;
  active: boolean | null;
  physical: boolean | null;
  stock: number | null;
};

/**
 * Поля v3-имён → параметры import_product. Валюта магазина или пусто — цена
 * базовая; другая валюта — своя цена в этой валюте (как «Цены по валютам» в
 * карточке). Пустой остаток у v4 склад не снимает — поле не трогаем.
 */
export function v4WriteOf(patch: Partial<Record<V4Col, unknown>>, base: string): V4Write {
  const price = typeof patch.price === "number" ? Math.round(patch.price * 100) : null;
  const cur = typeof patch.currency === "string" ? patch.currency.toUpperCase() : null;
  const foreign =
    price !== null && cur && cur !== base ? { currency: cur, amountMinor: price } : null;
  return {
    title: typeof patch.name === "string" ? patch.name : null,
    priceMinor: foreign ? null : price,
    foreign,
    description: typeof patch.description === "string" ? patch.description : null,
    keywords: typeof patch.keywords === "string" ? keywordsOf(patch.keywords) : null,
    active: typeof patch.is_active === "boolean" ? patch.is_active : null,
    physical:
      patch.fulfillment_kind === "physical"
        ? true
        : patch.fulfillment_kind === "digital"
          ? false
          : null,
    stock: typeof patch.stock_quantity === "number" ? patch.stock_quantity : null,
  };
}

const pickV4 = (patch: Record<string, unknown>): Partial<Record<V4Col, unknown>> => {
  const out: Partial<Record<V4Col, unknown>> = {};
  for (const c of V4_COLS) if (c in patch) out[c] = patch[c];
  return out;
};

const lineErr = (d: ProductDraft, e: unknown) =>
  `строка ${d.line} («${d.name}»): ${e instanceof Error ? e.message : String(e)}`;

const REFUSAL_TEXT: Record<string, string> = {
  bad_status: "сертификат или неверные данные — файлом не меняется",
  product_not_found: "товар не найден",
};

/** «new:Название» — категории ещё нет, создаётся только когда поле действительно пишется. */
const NEW_CAT = "new:";

async function writeProduct(
  db: V4Db,
  botId: string,
  input: {
    productId: string | null;
    w: V4Write;
    ref: string;
    by: string;
    /** Категории товара (153): id или NEW_CAT+название; undefined — не трогать. */
    categories?: string[];
  },
): Promise<string> {
  let id: string;
  try {
    const row = (
      await db.call("import_product", {
        p_bot_id: botId,
        p_product_id: input.productId,
        p_title: input.w.title,
        p_price_minor: input.w.priceMinor,
        p_description: input.w.description,
        p_keywords: input.w.keywords,
        p_active: input.w.active,
        p_physical: input.w.physical,
        p_stock: input.w.stock,
        p_ref: input.ref,
        p_created_by: input.by,
      })
    )[0];
    id = String(row?.import_product ?? "");
  } catch (e) {
    if (e instanceof V4RefusalError) throw new Error(REFUSAL_TEXT[e.code] ?? e.code);
    throw e;
  }
  if (!id) throw new Error("товар не записался");
  if (input.w.foreign) {
    const r = await setCurrencyPrice(db, {
      botId,
      productId: id,
      currency: input.w.foreign.currency,
      amountMinor: input.w.foreign.amountMinor,
    });
    if (!r.ok) throw new Error(`цена в ${input.w.foreign.currency} не записалась (${r.code})`);
  }
  if (input.categories) {
    const real: string[] = [];
    for (const c of input.categories) {
      const cid = c.startsWith(NEW_CAT)
        ? await ensureCategory(db, botId, c.slice(NEW_CAT.length))
        : c;
      if (cid) real.push(cid);
    }
    const r = await setProductCategories(db, { botId, productId: id, ids: real });
    if (!r.ok) throw new Error(`категория не записалась (${r.code})`);
  }
  return id;
}

/** Категория строки по названию: известная — её id, новая — NEW_CAT+название; null — не трогать. */
function categoryResolver(cats: Array<{ id: string; name: string; parentId: string | null }>) {
  const byName = new Map<string, string>();
  for (const c of [...cats].sort(
    (a, b) => Number(a.parentId !== null) - Number(b.parentId !== null),
  ))
    if (!byName.has(nameKey(c.name))) byName.set(nameKey(c.name), c.id);
  return (name: string | null): string | undefined =>
    name === null
      ? undefined
      : (byName.get(nameKey(name)) ?? `${NEW_CAT}${name.trim().slice(0, 80)}`);
}

/** Колонки файла, которые v4 не берёт: называем их, а не теряем молча. */
function ignoredNote(fields: ImportField[]): string[] {
  const hit = V4_IGNORED_FIELDS.filter((f) => fields.includes(f));
  if (hit.length === 0) return [];
  const names: Record<string, string> = {
    fileUrl: "Ссылка на материал",
    fileUrlKz: "Ссылка на материал (kk)",
    sortOrder: "Порядок",
  };
  return [
    `Колонки ${hit.map((f) => `«${names[f]}»`).join(", ")} в каталоге v4 не меняются: материалы загружаются в карточке товара`,
  ];
}

const skuMap = (ctx: Ctx) => new Map(Object.entries(ctx.tenant.settings.catalog_skus ?? {}));

/** Предпросмотр: что создастся и обновится. Ничего не пишет. */
export async function previewV4Import(
  ctx: Ctx,
  csv: string,
  maxRows = MAX_IMPORT_ROWS,
  db: V4Db = v4DbOf(ctx),
): Promise<ImportPreview> {
  const parsed = parseCatalogCsv(csv, { maxRows });
  const { products } = await v4CatalogIndex(db, ctx.tenant.id);
  const catOf = categoryResolver(await listCategories(db, ctx.tenant.id));
  const plan = planImport(
    parsed.drafts,
    products.map((p) => ({ id: p.id, name: p.title })),
    skuMap(ctx),
  );
  const sample = (action: "create" | "update", d: ProductDraft) => ({
    action,
    name: d.name,
    price: d.price,
    category: d.category,
  });
  return {
    ok: parsed.drafts.length > 0,
    fields: parsed.fields,
    unknownColumns: parsed.unknownColumns,
    errors: [
      ...parsed.errors,
      ...plan.repeats.map((d) => ({
        line: d.line,
        message: `«${d.name}» уже обновляется другой строкой файла — повтор пропущен`,
      })),
    ],
    warnings: [
      ...ignoredNote(parsed.fields).map((message) => ({ line: 1, message })),
      ...parsed.warnings,
    ],
    create: plan.create.length,
    update: plan.update.length,
    withPhotos: parsed.drafts.filter((d) => d.photos?.length).length,
    newCategories: [
      ...new Set(
        parsed.drafts
          .map((d) => catOf(d.category))
          .filter((c): c is string => Boolean(c?.startsWith(NEW_CAT)))
          .map((c) => c.slice(NEW_CAT.length)),
      ),
    ],
    samples: [
      ...plan.create.map((d) => sample("create", d)),
      ...plan.update.map(({ draft }) => sample("update", draft)),
    ].slice(0, 12),
  };
}

/**
 * Применить файл. Ключ остатка — номер строки и отпечаток файла: повтор того же
 * файла склад второй раз не двигает (stocktake сам по ключу).
 */
export async function applyV4Import(
  ctx: TenantContext,
  csv: string,
  by: string,
  db: V4Db = v4DbOf(ctx),
): Promise<ImportResult> {
  const startedAt = Date.now();
  const parsed = parseCatalogCsv(csv, { maxRows: MAX_IMPORT_ROWS });
  const { currency, products } = await v4CatalogIndex(db, ctx.tenant.id);
  const byId = new Map(products.map((p) => [p.id, p]));
  const catsBefore = await listCategories(db, ctx.tenant.id);
  const catOf = categoryResolver(catsBefore);
  const plan = planImport(
    parsed.drafts,
    products.map((p) => ({ id: p.id, name: p.title })),
    skuMap(ctx),
  );
  const result: ImportResult = {
    created: 0,
    updated: 0,
    categoriesCreated: 0,
    photosAdded: 0,
    errors: [
      ...parsed.errors.map((e) => `строка ${e.line}: ${e.message}`),
      ...plan.repeats.map(
        (d) =>
          `строка ${d.line}: «${d.name}» уже обновляется другой строкой файла — повтор пропущен`,
      ),
    ],
    warnings: [
      ...ignoredNote(parsed.fields),
      ...parsed.warnings.map((w) => `строка ${w.line}: ${w.message}`),
    ],
  };
  const fileKey = valueHash(csv);
  const newSkus: Record<string, string> = {};
  const wantPhotos: Array<{ id: string; draft: ProductDraft }> = [];
  const outOfTime = () => Date.now() - startedAt > IMPORT_DB_BUDGET_MS;
  let stoppedAt: number | null = null;

  const rows: Array<{ id: string | null; by: PlanMatch | null; d: ProductDraft }> = [
    ...plan.create.map((d) => ({ id: null, by: null, d })),
    ...plan.update.map((u) => ({ id: u.id, by: u.by, d: u.draft })),
  ];
  for (const { id, by: match, d } of rows) {
    if (outOfTime()) {
      stoppedAt = d.line;
      break;
    }
    try {
      const w = v4WriteOf(pickV4(patchOf(d, match ?? "id", undefined)), currency);
      if (!id && w.foreign)
        throw new Error(
          `цена в ${w.foreign.currency}, а магазин считает в ${currency}: укажите цену в ${currency}`,
        );
      const cat = catOf(d.category);
      const got = await writeProduct(db, ctx.tenant.id, {
        productId: id,
        w,
        ref: `import:${fileKey}:${d.line}`,
        by,
        ...(cat ? { categories: [cat] } : {}),
      });
      if (d.sku) newSkus[d.sku] = got;
      if (d.photos?.length && (!id || (byId.get(id)?.photos ?? 0) === 0))
        wantPhotos.push({ id: got, draft: d });
      if (id) result.updated++;
      else result.created++;
    } catch (e) {
      result.errors.push(lineErr(d, e));
    }
  }
  if (stoppedAt !== null)
    result.errors.push(
      `Время вышло на строке ${stoppedAt}: остальные не обработаны. Загрузите файл ещё раз — готовые товары найдутся по артикулу или названию и не задвоятся`,
    );
  if (parsed.fields.includes("category"))
    result.categoriesCreated = Math.max(
      0,
      (await listCategories(db, ctx.tenant.id)).length - catsBefore.length,
    );
  await rememberSkus(ctx, newSkus, result);
  await addV4Photos(ctx, db, wantPhotos, result, startedAt);
  return result;
}

async function rememberSkus(ctx: Ctx, newSkus: Record<string, string>, result: ImportResult) {
  const known = skuMap(ctx);
  let room = Math.max(0, MAX_CATALOG_SKUS - known.size);
  let skipped = 0;
  for (const k of Object.keys(newSkus)) {
    if (known.get(k) === newSkus[k]) {
      delete newSkus[k];
      continue;
    }
    if (known.has(k)) continue;
    if (room > 0) room--;
    else {
      delete newSkus[k];
      skipped++;
    }
  }
  if (skipped)
    result.warnings.push(
      `Запомнено не больше ${MAX_CATALOG_SKUS} артикулов: ещё ${skipped} не запомнены, при повторной загрузке такие товары найдутся по названию`,
    );
  if (Object.keys(newSkus).length === 0) return;
  try {
    await patchTenantSettings(ctx.tenant.id, { catalog_skus: newSkus });
  } catch (e) {
    result.errors.push(
      `Артикулы не сохранились (${e instanceof Error ? e.message : String(e)}): повторная загрузка найдёт товары по названию`,
    );
  }
}

const PHOTO_PARALLEL = 4;

/** Фото по ссылкам: новому товару и тому, у кого фото ещё нет. Повтор фото не задваивает. */
async function addV4Photos(
  ctx: TenantContext,
  db: V4Db,
  list: Array<{ id: string; draft: ProductDraft }>,
  result: ImportResult,
  startedAt: number,
): Promise<void> {
  const left = () => IMPORT_TOTAL_BUDGET_MS - (Date.now() - startedAt);
  let skippedForTime = 0;
  const one = async ({ id, draft: d }: (typeof list)[number]) => {
    const keys: string[] = [];
    for (const url of d.photos ?? []) {
      if (left() < 5_000) {
        skippedForTime++;
        break;
      }
      const r = await storeImportPhoto(ctx, url, Math.min(15_000, left()));
      if (r.ok) keys.push(r.key);
      else
        result.warnings.push(
          `строка ${d.line} («${d.name}»): фото ${url.slice(0, 60)} — ${r.reason}`,
        );
    }
    if (keys.length === 0) return;
    const saved = await setProductPhotos(db, { botId: ctx.tenant.id, productId: id, paths: keys });
    if (saved.ok) result.photosAdded++;
    else
      result.errors.push(
        `строка ${d.line} («${d.name}»): фото скачались, но не сохранились (${saved.code})`,
      );
  };
  for (let i = 0; i < list.length; i += PHOTO_PARALLEL)
    await Promise.all(list.slice(i, i + PHOTO_PARALLEL).map(one));
  if (skippedForTime > 0)
    result.errors.push(
      `Фото не успели скачаться у ${skippedForTime} товаров: загрузите файл ещё раз — товары найдутся, недостающие фото докачаются`,
    );
}

/**
 * Таблица у магазина v4 — те же правила, что syncFromCsv у v3: ночью только
 * то, чем таблица уже владеет; ручные правки продавца не затираются; пропавшие
 * скрываются только по настройке и не при массовой пропаже; удалённое заново не
 * создаётся. Ничего не удаляет.
 */
export async function syncV4FromCsv(
  ctx: TenantContext,
  csv: string,
  cfg: SheetConfig,
  mode: "interactive" | "nightly",
  db: V4Db = v4DbOf(ctx),
): Promise<SheetRun> {
  const parsed = parseCatalogCsv(csv);
  if (!parsed.fields.includes("name")) return { ok: false, reason: "noHeader" };
  if (parsed.drafts.length === 0) return { ok: false, reason: "empty" };
  const interactive = mode === "interactive";
  const by = interactive ? "admin:sheet" : "system:sheet";
  const { currency, products } = await v4CatalogIndex(db, ctx.tenant.id);
  const byId = new Map(products.map((p) => [p.id, p]));
  const state = parseSheetState(await getSetting(ctx as TenantContext, SHEET_STATE_KEY));
  const out: SheetSyncOk = {
    ok: true,
    created: 0,
    updated: 0,
    hidden: 0,
    restored: 0,
    kept: 0,
    needsReview: 0,
    skippedDeleted: 0,
    guard: false,
    errors: [
      ...ignoredNote(parsed.fields),
      ...parsed.errors.map((e) => `строка ${e.line}: ${e.message}`),
    ],
  };
  const next: SheetState = {};
  const goneIds = new Set<string>();
  const goneNames = new Set<string>();
  for (const [id, e] of Object.entries(state))
    if (!byId.has(id)) {
      goneIds.add(id);
      goneNames.add(e.n);
      if (!interactive) next[id] = e;
    }
  const fileKey = valueHash(csv);
  const catOf = categoryResolver(await listCategories(db, ctx.tenant.id));
  /** Новая категория создаётся, только когда поле правда пишется; в отпечаток — настоящий id. */
  const realCats = async (v: unknown): Promise<string[]> => {
    const out: string[] = [];
    for (const c of Array.isArray(v) ? (v as string[]) : []) {
      const id = c.startsWith(NEW_CAT)
        ? await ensureCategory(db, ctx.tenant.id, c.slice(NEW_CAT.length))
        : c;
      if (id) out.push(id);
    }
    return out;
  };
  const plan = planImport(
    parsed.drafts,
    products.map((p) => ({ id: p.id, name: p.title })),
  );
  const present = new Set<string>();
  for (const { id, by: match, draft } of plan.update) {
    const cur = currentOf(byId.get(id)!, currency);
    const entry = state[id];
    if (!entry && !interactive) {
      out.needsReview++;
      continue;
    }
    present.add(id);
    const patch = pickV4(patchOf(draft, match, catOf(draft.category)) as Record<string, unknown>);
    const restore = Boolean(entry?.hidden) && patch.is_active === undefined;
    if (restore) patch.is_active = true;
    const h = { ...(entry?.h ?? {}) };
    const write: Partial<Record<V4Col, unknown>> = {};
    for (const [col, value] of Object.entries(patch) as Array<[V4Col, unknown]>) {
      const d = decideField({
        cur: cur[col],
        next: value,
        rec: entry?.h[col],
        overwriteManual: cfg.overwriteManual,
        interactive,
      });
      if (d === "keep") {
        out.kept++;
        continue;
      }
      if (d === "write") write[col] = value;
      else h[col] = valueHash(value);
    }
    // Цена в чужой валюте пишется только вместе с ценой.
    if (write.currency !== undefined && write.price === undefined) {
      if (patch.price !== undefined) write.price = patch.price;
      else delete write.currency;
    }
    if (write.price !== undefined && write.currency === undefined && patch.currency !== undefined)
      write.currency = patch.currency;
    try {
      if (write.category_ids !== undefined) write.category_ids = await realCats(write.category_ids);
      if (Object.keys(write).length > 0) {
        await writeProduct(db, ctx.tenant.id, {
          productId: id,
          w: v4WriteOf(write, currency),
          ref: `sheet:${fileKey}:${draft.line}`,
          by,
          ...(write.category_ids !== undefined
            ? { categories: write.category_ids as string[] }
            : {}),
        });
        out.updated++;
        if (restore && write.is_active === true) out.restored++;
      }
      for (const [col, value] of Object.entries(write)) h[col] = valueHash(value);
    } catch (e) {
      out.errors.push(lineErr(draft, e));
    }
    next[id] = { n: nameKey(byId.get(id)!.title), h };
  }

  for (const d of plan.create) {
    if (!interactive && ((d.id && goneIds.has(d.id)) || goneNames.has(nameKey(d.name)))) {
      out.skippedDeleted++;
      continue;
    }
    try {
      const patch = pickV4(patchOf(d, "id", catOf(d.category)) as Record<string, unknown>);
      if (patch.category_ids !== undefined) patch.category_ids = await realCats(patch.category_ids);
      const w = v4WriteOf(patch, currency);
      if (w.foreign)
        throw new Error(
          `цена в ${w.foreign.currency}, а магазин считает в ${currency}: укажите цену в ${currency}`,
        );
      const id = await writeProduct(db, ctx.tenant.id, {
        productId: null,
        w,
        ref: `sheet:${fileKey}:${d.line}`,
        by,
        ...(patch.category_ids !== undefined ? { categories: patch.category_ids as string[] } : {}),
      });
      const h: Record<string, string> = {};
      for (const [col, value] of Object.entries(patch)) h[col] = valueHash(value);
      next[id] = { n: nameKey(d.name), h };
      out.created++;
    } catch (e) {
      out.errors.push(lineErr(d, e));
    }
  }

  const { hide, guard } = planHide({
    hideMissing: cfg.hideMissing,
    state,
    present,
    existing: new Map(products.map((p) => [p.id, { is_active: p.status === "active" }])),
  });
  out.guard = guard;
  const toHide = new Set(hide);
  for (const [id, e] of Object.entries(state)) {
    if (present.has(id) || !byId.has(id)) continue;
    if (!toHide.has(id)) {
      next[id] = e;
      continue;
    }
    try {
      await writeProduct(db, ctx.tenant.id, {
        productId: id,
        w: v4WriteOf({ is_active: false }, currency),
        ref: `sheet:${fileKey}:hide`,
        by,
      });
      out.hidden++;
      next[id] = { ...e, h: { ...e.h, is_active: valueHash(false) }, hidden: true };
    } catch (err) {
      out.errors.push(
        `скрыть «${byId.get(id)!.title}»: ${err instanceof Error ? err.message : String(err)}`,
      );
      next[id] = e;
    }
  }

  if (!(await trySetSetting(ctx as TenantContext, SHEET_STATE_KEY, JSON.stringify(next))))
    out.errors.push("не сохранилась память о товарах из таблицы");
  out.errors = out.errors.slice(0, 50);
  return out;
}

/** Таблица магазина v4: общий runSheetSync/previewSheet с записью в каталог v4. */
export const V4_SHEET_ENGINE: SheetEngine = {
  preview: (ctx, csv) => previewV4Import(ctx, csv, Infinity),
  sync: (ctx, csv, cfg, mode) => syncV4FromCsv(ctx, csv, cfg, mode),
};

/**
 * Каталог v4 в CSV для правки и загрузки обратно: id, чтобы строка нашла свой
 * товар, и только колонки, которые импорт v4 записывает. Заголовки русские —
 * их узнаёт разбор (как у выгрузки v3). Варианты не выгружаются: их цена и
 * остаток правятся в карточке.
 */
export async function v4ProductsCsv(
  db: V4Db,
  botId: string,
): Promise<{ csv: string; count: number }> {
  const { toCsv } = await import("@/core/export/csv");
  const { currency, products } = await v4CatalogIndex(db, botId);
  const catName = new Map((await listCategories(db, botId)).map((c) => [c.id, c.name]));
  const rows = products.filter((p) => p.kind !== "gift");
  const csv = toCsv(
    [
      "id",
      "Название",
      "Цена",
      "Валюта",
      "Категория",
      "Описание",
      "Ключевые слова",
      "В продаже",
      "Остаток",
      "Тип",
    ],
    rows.map((p) => [
      p.id,
      p.title,
      p.priceMinor / 100,
      currency,
      // Импорт берёт одну категорию — первую, как выгрузка v3.
      catName.get(p.categoryIds[0] ?? "") ?? "",
      p.description,
      p.keywords,
      p.status === "active" ? "да" : "нет",
      p.trackStock ? p.onHand : "",
      p.physical ? "физический" : "цифровой",
    ]),
  );
  return { csv, count: rows.length };
}
