import { attempt } from "../../core/db";
import { listProducts, moveStock, saveProduct, stocktake, setPreorder } from "../../core/platform";
import { str, num, productByTitle, uuid, type AssistantAction } from "./kit";

/** Каталог: товары, цены, курсы, варианты, ссылки и тексты, склад, предзаказ, наборы. */
export const CATALOG_ACTIONS: AssistantAction[] = [
  {
    name: "list_products",
    description: "Товары магазина: название, вид, статус, цена (минорные единицы), остаток.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({ ok: true, data: await listProducts(ctx.db, ctx.botId) }),
  },
  {
    name: "add_product",
    description:
      "Добавить товар: название, вид (file — файл или курс, club — доступ в клуб на срок), цена в целых деньгах валюты магазина, описание. physical: true — вещь (доставка или самовывоз: торт, букет, книга).",
    input: {
      type: "object",
      properties: {
        title: { type: "string" },
        kind: { type: "string", enum: ["file", "club"] },
        price: { type: "number", minimum: 0 },
        description: { type: "string" },
        physical: { type: "boolean" },
      },
      required: ["title", "kind", "price"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.title);
      const price = num(input.price);
      const kind = input.kind === "club" ? "club" : input.kind === "file" ? "file" : null;
      if (!title || price == null || price < 0 || !kind) return { ok: false, reason: "bad_input" };
      const r = await saveProduct(ctx.db, {
        botId: ctx.botId,
        title,
        kind,
        priceMinor: Math.round(price * 100),
        description: str(input.description),
        physical: input.physical === true,
      });
      return r.ok
        ? { ok: true, data: { product_id: r.value, title } }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "set_product_price",
    description:
      "Сменить цену товара (по точному названию из list_products), цена в целых деньгах.",
    input: {
      type: "object",
      properties: { title: { type: "string" }, price: { type: "number", minimum: 0 } },
      required: ["title", "price"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.title);
      const price = num(input.price);
      if (!title || price == null || price < 0) return { ok: false, reason: "bad_input" };
      const matches = (await listProducts(ctx.db, ctx.botId)).filter(
        (p) => p.title.toLowerCase() === title.toLowerCase(),
      );
      if (matches.length !== 1)
        return { ok: false, reason: matches.length ? "ambiguous" : "not_found" };
      const p = matches[0]!;
      const r = await saveProduct(ctx.db, {
        botId: ctx.botId,
        productId: p.id,
        title: p.title,
        kind: p.kind === "club" ? "club" : "file",
        priceMinor: Math.round(price * 100),
        description: p.description,
        trackStock: p.trackStock,
      });
      return r.ok
        ? {
            ok: true,
            data: { title: p.title, price_minor: Math.round(price * 100) },
            before: { product_id: p.id, price_minor: p.priceMinor },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as { product_id?: unknown; price_minor?: unknown } | null;
      const p = (await listProducts(ctx.db, ctx.botId)).find((x) => x.id === before?.product_id);
      const price = num(before?.price_minor);
      if (!p || price == null) return false;
      const r = await saveProduct(ctx.db, {
        botId: ctx.botId,
        productId: p.id,
        title: p.title,
        kind: p.kind === "club" ? "club" : "file",
        priceMinor: price,
        description: p.description,
        trackStock: p.trackStock,
      });
      return r.ok;
    },
  },
  {
    name: "list_rates",
    description:
      "Курсы валют магазина: сколько единиц валюты за одну единицу основной валюты. По ним бот считает цену товара в другой валюте, если у товара нет своей цены.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { listFxRates } = await import("../../seller/media-rates");
      return { ok: true, data: await listFxRates(ctx.db, ctx.botId) };
    },
  },
  {
    name: "set_rate",
    description:
      "Поставить курс валюты (код из трёх латинских букв, например RUB): units_per_base — сколько единиц этой валюты за одну единицу основной валюты магазина. Откат вернёт прежний курс.",
    input: {
      type: "object",
      properties: {
        currency: { type: "string" },
        units_per_base: { type: "number", exclusiveMinimum: 0 },
      },
      required: ["currency", "units_per_base"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const currency = str(input.currency)?.toUpperCase() ?? null;
      const units = num(input.units_per_base);
      if (!currency || !/^[A-Z]{3}$/.test(currency) || units == null || !(units > 0))
        return { ok: false, reason: "bad_input" };
      const { listFxRates, setFxRate } = await import("../../seller/media-rates");
      const before = (await listFxRates(ctx.db, ctx.botId)).find((r) => r.currency === currency);
      const r = await setFxRate(ctx.db, { botId: ctx.botId, currency, unitsPerBase: units });
      return r.ok
        ? {
            ok: true,
            data: { currency, units_per_base: units },
            before: { currency, units_per_base: before?.unitsPerBase ?? null },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as { currency?: unknown; units_per_base?: unknown } | null;
      const currency = str(before?.currency);
      const units = num(before?.units_per_base);
      // Курса раньше не было: удалять нечем (решение 2), откат не делаем.
      if (!currency || units == null) return false;
      const { setFxRate } = await import("../../seller/media-rates");
      return (await setFxRate(ctx.db, { botId: ctx.botId, currency, unitsPerBase: units })).ok;
    },
  },
  {
    name: "list_variants",
    description:
      "Варианты товара (размер, цвет): id, название, цена, продаётся или снят. product_id — из list_products.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { listVariants } = await import("../../seller/variants");
      return { ok: true, data: await listVariants(ctx.db, ctx.botId, productId) };
    },
  },
  {
    name: "save_variant",
    description:
      "Добавить вариант товара («M», «красный») с ценой в целых деньгах; variant_id — переименовать и сменить цену. С вариантами покупатель сначала выбирает вариант. product_id — из list_products.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        label: { type: "string" },
        price: { type: "number", minimum: 0 },
        variant_id: { type: "string" },
      },
      required: ["product_id", "label", "price"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const label = str(input.label);
      const price = num(input.price);
      if (!productId || !label || price == null || price < 0)
        return { ok: false, reason: "bad_input" };
      const { saveVariant } = await import("../../seller/variants");
      const variantId = str(input.variant_id);
      const r = await saveVariant(ctx.db, {
        botId: ctx.botId,
        parentId: productId,
        label,
        priceMinor: Math.round(price * 100),
        ...(variantId ? { variantId } : {}),
      });
      return r.ok
        ? { ok: true, data: { variant_id: r.value, label } }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "set_variant_active",
    description:
      "Снять вариант товара с продажи (active: false) или вернуть (true). Откат вернёт как было.",
    input: {
      type: "object",
      properties: { variant_id: { type: "string" }, active: { type: "boolean" } },
      required: ["variant_id", "active"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const variantId = str(input.variant_id);
      if (!variantId || typeof input.active !== "boolean")
        return { ok: false, reason: "bad_input" };
      const { setVariantActive } = await import("../../seller/variants");
      const done = await setVariantActive(ctx.db, {
        botId: ctx.botId,
        variantId,
        active: input.active,
      });
      return done
        ? {
            ok: true,
            data: { variant_id: variantId, active: input.active },
            before: { variant_id: variantId, active: !input.active },
          }
        : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      const before = e.before as { variant_id?: unknown; active?: unknown } | null;
      const variantId = str(before?.variant_id);
      if (!variantId || typeof before?.active !== "boolean") return false;
      const { setVariantActive } = await import("../../seller/variants");
      return setVariantActive(ctx.db, { botId: ctx.botId, variantId, active: before.active });
    },
  },
  {
    name: "currency_prices",
    description:
      "Цены товара в других валютах: своя цена (own) или по курсу. product_id — из list_products.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { listCurrencyPrices } = await import("../../seller/media-rates");
      return { ok: true, data: await listCurrencyPrices(ctx.db, ctx.botId, productId) };
    },
  },
  {
    name: "set_currency_price",
    description:
      "Своя цена товара в другой валюте (не основной), в целых деньгах этой валюты: «в рублях 990». price пропущен — снова по курсу. product_id — из list_products. Откат вернёт прежнюю цену.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        currency: { type: "string" },
        price: { type: "number", minimum: 0 },
      },
      required: ["product_id", "currency"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const currency = str(input.currency)?.toUpperCase() ?? null;
      const price = input.price == null ? null : num(input.price);
      if (!productId || !currency || !/^[A-Z]{3}$/.test(currency))
        return { ok: false, reason: "bad_input" };
      if (input.price != null && (price == null || price < 0))
        return { ok: false, reason: "bad_input" };
      const { listCurrencyPrices, setCurrencyPrice } = await import("../../seller/media-rates");
      const was = (await listCurrencyPrices(ctx.db, ctx.botId, productId)).find(
        (p) => p.currency === currency,
      );
      const amountMinor = price == null ? null : Math.round(price * 100);
      const r = await setCurrencyPrice(ctx.db, {
        botId: ctx.botId,
        productId,
        currency,
        amountMinor,
      });
      return r.ok
        ? {
            ok: true,
            data: { product_id: productId, currency, amount_minor: amountMinor },
            before: {
              product_id: productId,
              currency,
              amount_minor: was?.own ? was.amountMinor : null,
            },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as {
        product_id?: unknown;
        currency?: unknown;
        amount_minor?: unknown;
      } | null;
      const productId = str(before?.product_id);
      const currency = str(before?.currency);
      if (!productId || !currency) return false;
      const { setCurrencyPrice } = await import("../../seller/media-rates");
      return (
        await setCurrencyPrice(ctx.db, {
          botId: ctx.botId,
          productId,
          currency,
          amountMinor: num(before?.amount_minor),
        })
      ).ok;
    },
  },
  {
    name: "product_links",
    description:
      "«С этим берут» у товара: до 3 связанных живых товаров (id, title) по порядку. Их покупатель видит в карточке товара с кнопками «+ товар».",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    module: "upsell",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { productLinks } = await import("../../seller/product-links");
      return { ok: true, data: await productLinks(ctx.db, ctx.botId, productId) };
    },
  },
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
    name: "set_product_links",
    description:
      "Задать «С этим берут» у товара: related — id до 3 других живых товаров магазина по порядку показа; пустой список убирает связи. Список заменяется целиком (откат вернёт прежний).",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        related: { type: "array", items: { type: "string" }, maxItems: 3 },
      },
      required: ["product_id", "related"],
    },
    minRole: "manager",
    write: true,
    module: "upsell",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const related = Array.isArray(input.related) ? input.related.map((x) => str(x)) : null;
      if (!productId || !related || related.some((x) => !x))
        return { ok: false, reason: "bad_input" };
      const { productLinks, setProductLinks } = await import("../../seller/product-links");
      const before = (await productLinks(ctx.db, ctx.botId, productId)).map((r) => r.id);
      const r = await setProductLinks(ctx.db, {
        botId: ctx.botId,
        productId,
        related: related as string[],
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? { ok: true, data: { saved: related.length }, before: { productId, related: before } }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; related?: unknown } | null;
      const productId = str(b?.productId);
      if (!productId || !Array.isArray(b?.related)) return false;
      const { setProductLinks } = await import("../../seller/product-links");
      const r = await setProductLinks(ctx.db, {
        botId: ctx.botId,
        productId,
        related: b.related.map((x) => String(x)),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "product_texts",
    description:
      "Переводы карточки товара: название и описание по языкам (ru, kk, en, uz). Языка нет в списке — покупатель на нём видит исходный текст товара.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { productTexts } = await import("../../seller/product-texts");
      return { ok: true, data: await productTexts(ctx.db, ctx.botId, productId) };
    },
  },
  {
    name: "set_product_text",
    description:
      "Сохранить перевод карточки товара на один язык (ru, kk, en, uz): title до 200 знаков, description до 4000 или пусто. Пустой title убирает перевод. Переводи сам, цены, размеры и названия брендов не меняй. Откат вернёт прежний перевод.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        lang: { type: "string", enum: ["ru", "kk", "en", "uz"] },
        title: { type: "string" },
        description: { type: "string" },
      },
      required: ["product_id", "lang", "title"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const lang = str(input.lang);
      const title = typeof input.title === "string" ? input.title : null;
      const { TEXT_LANGS, productTexts, setProductText } =
        await import("../../seller/product-texts");
      if (
        !productId ||
        title === null ||
        !(TEXT_LANGS as readonly (string | null)[]).includes(lang)
      )
        return { ok: false, reason: "bad_input" };
      const l = lang as (typeof TEXT_LANGS)[number];
      const before = (await productTexts(ctx.db, ctx.botId, productId)).find((t) => t.lang === l);
      const r = await setProductText(ctx.db, {
        botId: ctx.botId,
        productId,
        lang: l,
        title,
        description: str(input.description),
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { saved: true },
            before: {
              productId,
              lang: l,
              title: before?.title ?? "",
              description: before?.description ?? null,
            },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as {
        productId?: unknown;
        lang?: unknown;
        title?: unknown;
        description?: unknown;
      } | null;
      const productId = str(b?.productId);
      const { TEXT_LANGS, setProductText } = await import("../../seller/product-texts");
      if (!productId || !(TEXT_LANGS as readonly unknown[]).includes(b?.lang)) return false;
      const r = await setProductText(ctx.db, {
        botId: ctx.botId,
        productId,
        lang: b!.lang as (typeof TEXT_LANGS)[number],
        title: typeof b?.title === "string" ? b.title : "",
        description: str(b?.description),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "move_stock",
    description:
      "Склад товара (по точному названию): receipt — приход, writeoff — списание, stocktake — пересчёт (qty = сколько есть на самом деле). Себестоимость не пишется.",
    input: {
      type: "object",
      properties: {
        title: { type: "string" },
        reason: { type: "string", enum: ["receipt", "writeoff", "stocktake"] },
        qty: { type: "integer", minimum: 0, maximum: 100000 },
      },
      required: ["title", "reason", "qty"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.title);
      const qty = num(input.qty);
      const reason = input.reason;
      if (
        !title ||
        qty == null ||
        !Number.isInteger(qty) ||
        qty < 0 ||
        qty > 100000 ||
        (reason !== "receipt" && reason !== "writeoff" && reason !== "stocktake") ||
        (reason !== "stocktake" && qty === 0)
      )
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const ref = `assistant:${crypto.randomUUID()}`;
      const by = `assistant:${ctx.actor}`;
      const r =
        reason === "stocktake"
          ? await stocktake(ctx.db, {
              botId: ctx.botId,
              productId: found.product.id,
              target: qty,
              externalRef: ref,
              by,
            })
          : await moveStock(ctx.db, {
              botId: ctx.botId,
              productId: found.product.id,
              delta: reason === "writeoff" ? -qty : qty,
              reason,
              externalRef: ref,
              by,
            });
      return r.ok
        ? { ok: true, data: { title: found.product.title, reason, qty, stock: r.value } }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "set_preorder",
    description:
      "Предзаказ товара со складом (по точному названию): on — принимать заказы, когда остатка нет; from — дата отправки ГГГГ-ММ-ДД (необязательно). Без предзаказа закончившийся товар не продаётся.",
    input: {
      type: "object",
      properties: {
        title: { type: "string" },
        on: { type: "boolean" },
        from: { type: "string" },
      },
      required: ["title", "on"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.title);
      const from = str(input.from) || null;
      if (!title || typeof input.on !== "boolean" || (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)))
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const done = await setPreorder(ctx.db, {
        botId: ctx.botId,
        productId: found.product.id,
        on: input.on,
        from,
      });
      return done
        ? { ok: true, data: { title: found.product.title, on: input.on, from } }
        : { ok: false, reason: "stock_off" };
    },
  },
  {
    name: "stock_forecast",
    description:
      "Прогноз «кончается»: по продажам за days дней (7..90, по умолчанию 28) — на сколько дней хватит остатка у каждого товара со складом (days_left, отсортировано: скоро кончится — первым). Товаров без продаж в окне нет.",
    input: {
      type: "object",
      properties: { days: { type: "integer", minimum: 7, maximum: 90 } },
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const days = num(input.days);
      if (days !== null && (!Number.isInteger(days) || days < 7 || days > 90))
        return { ok: false, reason: "bad_input" };
      const { stockForecast } = await import("../../seller/stock-forecast");
      return {
        ok: true,
        data: await stockForecast(ctx.db, ctx.botId, days !== null ? { days } : {}),
      };
    },
  },
  {
    name: "save_bundle",
    description:
      "Набор в каталоге: название, цена набора и скидка в рублях/тенге (не в тиынах), валюта, состав (товар и количество). Покупатель получает одну карточку набора.",
    input: {
      type: "object",
      properties: {
        title: { type: "string" },
        price: { type: "number", exclusiveMinimum: 0 },
        discount: { type: "number", minimum: 0 },
        currency: { type: "string" },
        items: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            properties: {
              product_id: { type: "string" },
              qty: { type: "integer", minimum: 1 },
            },
            required: ["product_id", "qty"],
          },
        },
      },
      required: ["title", "price", "currency", "items"],
    },
    minRole: "manager",
    write: true,
    module: "bundles",
    run: async (ctx, input) => {
      const title = str(input.title);
      const price = num(input.price);
      const discount = input.discount === undefined ? 0 : num(input.discount);
      const currency = str(input.currency)?.toUpperCase() ?? null;
      const raw = Array.isArray(input.items) ? (input.items as Record<string, unknown>[]) : [];
      const items = raw.map((it) => ({
        product_id: uuid(it?.product_id),
        qty: num(it?.qty),
      }));
      if (
        !title ||
        price == null ||
        !(price > 0) ||
        discount == null ||
        discount < 0 ||
        discount > price ||
        !currency ||
        !/^[A-Z]{3}$/.test(currency) ||
        items.length === 0 ||
        items.some(
          (it) => !it.product_id || it.qty == null || !Number.isInteger(it.qty) || it.qty < 1,
        )
      )
        return { ok: false, reason: "bad_input" };
      const r = await attempt(() =>
        ctx.db.call("save_bundle", {
          p_bot_id: ctx.botId,
          p_title: title,
          p_price_minor: Math.round(price * 100),
          p_discount_minor: Math.round(discount * 100),
          p_currency: currency,
          p_items: items,
        }),
      );
      if (!r.ok) return { ok: false, reason: r.code };
      const id = r.value[0]?.save_bundle;
      return typeof id === "string"
        ? { ok: true, data: { bundle_id: id, title } }
        : { ok: false, reason: "not_found" };
    },
  },
];
