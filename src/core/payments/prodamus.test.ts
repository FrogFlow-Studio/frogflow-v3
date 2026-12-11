import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildProdamusLink,
  normalizeFormUrl,
  chargeRef,
  parseChargeRef,
  parsePhpForm,
  prodamusCharge,
  prodamusAccepts,
  prodamusConfig,
  prodamusCardCurrency,
  prodamusOutcome,
  prodamusSign,
  prodamusSumNote,
  verifyProdamusSign,
  prodamusShownFor,
  manualHiddenFor,
} from "./prodamus";

const s = {
  prodamus_enabled: "true",
  prodamus_form_url: "kopilka.payform.ru",
  prodamus_secret_key: "secret",
};

describe("Продамус", () => {
  it("«Картой РФ только для России»: другой стране кнопки нет, заказу без страны — есть (AATeach 07.12)", () => {
    const on = prodamusConfig({ ...s, prodamus_ru_only: "true" }, true);
    if (!on.ready) throw new Error("не готово");
    expect(prodamusShownFor(on, "KZ")).toBe(false);
    expect(prodamusShownFor(on, "OTHER")).toBe(false);
    expect(prodamusShownFor(on, "ru")).toBe(true);
    expect(prodamusShownFor(on, null)).toBe(true);
    const off = prodamusConfig(s, true);
    if (!off.ready) throw new Error("не готово");
    expect(prodamusShownFor(off, "KZ")).toBe(true);
  });

  it("«России — только картой РФ»: реквизиты прячутся только у России и только при готовой кассе", () => {
    const on = prodamusConfig({ ...s, prodamus_ru_no_manual: "true" }, true);
    expect(manualHiddenFor(on, "RU")).toBe(true);
    expect(manualHiddenFor(on, "KZ")).toBe(false);
    expect(manualHiddenFor(on, null)).toBe(false);
    expect(manualHiddenFor(prodamusConfig(s, true), "RU")).toBe(false);
    expect(manualHiddenFor({ ready: false }, "RU")).toBe(false);
    expect(
      manualHiddenFor(prodamusConfig({ ...s, prodamus_ru_no_manual: "true" }, false), "RU"),
    ).toBe(false);
  });

  it("настройка готова только с модулем, тумблером, адресом формы и ключом", () => {
    expect(prodamusConfig(s, true)).toEqual({
      ready: true,
      formUrl: "https://kopilka.payform.ru",
      secretKey: "secret",
      currency: "RUB",
      rate: null,
      payHint: null,
      ruOnly: false,
      ruNoManual: false,
      itemName: false,
    });
    expect(prodamusConfig({ ...s, prodamus_pay_hint: "  Укажите телефон  " }, true)).toMatchObject({
      payHint: "Укажите телефон",
    });
    expect(prodamusConfig(s, false).ready).toBe(false);
    expect(prodamusConfig({ ...s, prodamus_enabled: "false" }, true).ready).toBe(false);
    expect(prodamusConfig({ ...s, prodamus_secret_key: " " }, true).ready).toBe(false);
    expect(prodamusConfig({ ...s, prodamus_form_url: "" }, true).ready).toBe(false);
  });

  it("валюта кассы из настройки; кнопка только у заказов в ней", () => {
    const cfg = prodamusConfig({ ...s, prodamus_currency: "kzt" }, true);
    if (!cfg.ready) throw new Error("not ready");
    expect(cfg.currency).toBe("KZT");
    expect(prodamusAccepts(cfg, "KZT")).toBe(true);
    expect(prodamusAccepts(cfg, "RUB")).toBe(false);
    // У кассы в тенге курс — тенге за 1 ₽: заказ в рублях выставляется в тенге.
    const kzt = prodamusConfig({ ...s, prodamus_currency: "KZT", prodamus_rate: "5.8" }, true);
    if (!kzt.ready) throw new Error("not ready");
    expect(prodamusCharge(kzt, 100, "RUB")).toEqual({ amount: 580, currency: "KZT" });
  });

  it("форма на .kz считает только в тенге: валюта кассы KZT, заказ в тенге как есть", () => {
    // Копилка Русоведа, 09.10.2026: RUB и курс 5,23 — форма proeducation.kz выставила
    // 1148 ₸ за заказ на 6000 ₸ (параметр currency она не берёт).
    const cfg = prodamusConfig(
      {
        ...s,
        prodamus_form_url: "https://kopilka-rusoveda.proeducation.kz/",
        prodamus_currency: "RUB",
        prodamus_rate: "5.23",
      },
      true,
    );
    if (!cfg.ready) throw new Error("not ready");
    expect(cfg.currency).toBe("KZT");
    expect(prodamusCharge(cfg, 6000, "KZT")).toEqual({ amount: 6000, currency: "KZT" });
  });

  it("форма на .kz и заказ в рублях: без курса кнопки нет, с курсом — тенге вверх до целого", () => {
    // Копилка русоведа 09.10: цена для России 490 ₽, Продамус списывает с карты РФ
    // 41,98 ₽ за 150 ₸ — курс 3,573 ₸ за 1 ₽, и 1751 ₸ дают те же 490 ₽.
    const kz = { ...s, prodamus_form_url: "kopilka-rusoveda.proeducation.kz" };
    const plain = prodamusConfig(kz, true);
    if (!plain.ready) throw new Error("not ready");
    expect(prodamusAccepts(plain, "RUB")).toBe(false);
    expect(prodamusCharge(plain, 490, "RUB")).toBeNull();
    const cfg = prodamusConfig({ ...kz, prodamus_rate: "3,573" }, true);
    if (!cfg.ready) throw new Error("not ready");
    expect(prodamusAccepts(cfg, "RUB")).toBe(true);
    // 490 × 3,573 = 1750,77 → 1751 ₸: продавец не получает меньше рублёвой цены.
    expect(prodamusCharge(cfg, 490, "RUB")).toEqual({ amount: 1751, currency: "KZT" });
    expect(prodamusCharge(cfg, 1500, "KZT")).toEqual({ amount: 1500, currency: "KZT" });
    expect(prodamusAccepts(cfg, "USD")).toBe(false);
  });

  it("касса в рублях, цены в тенге: без курса кнопки нет, с курсом — рубли вверх до целого", () => {
    const plain = prodamusConfig(s, true);
    if (!plain.ready) throw new Error("not ready");
    expect(prodamusAccepts(plain, "KZT")).toBe(false);
    expect(prodamusCharge(plain, 1500, "KZT")).toBeNull();
    expect(prodamusCharge(plain, 990.5, "RUB")).toEqual({ amount: 990.5, currency: "RUB" });
    const cfg = prodamusConfig({ ...s, prodamus_rate: "5,8" }, true);
    if (!cfg.ready) throw new Error("not ready");
    expect(cfg.rate).toBe(5.8);
    expect(prodamusAccepts(cfg, "KZT")).toBe(true);
    // 1500 / 5,8 = 258,6… → 259 ₽: продавец не получает меньше цены в тенге.
    expect(prodamusCharge(cfg, 1500, "KZT")).toEqual({ amount: 259, currency: "RUB" });
    // Ровно делится — без лишнего рубля.
    expect(prodamusCharge(cfg, 580, "kzt")).toEqual({ amount: 100, currency: "RUB" });
    expect(prodamusCharge(cfg, 10, "USD")).toBeNull();
  });

  it("сумма к списанию в order_id под нашей подписью: подменить сумму или чужой ключ нельзя", () => {
    const cfg = prodamusConfig(s, true);
    if (!cfg.ready) throw new Error("not ready");
    const ref = chargeRef(cfg, 42, { amount: 259, currency: "RUB" });
    expect(ref).toMatch(/^42-25900-[0-9a-f]{16}$/);
    expect(parseChargeRef(cfg, ref)).toEqual({ orderId: 42, amount: 259, currency: "RUB" });
    expect(parseChargeRef(cfg, ref.replace("-25900-", "-100-"))).toBeNull();
    expect(parseChargeRef(cfg, ref.replace(/^42-/, "43-"))).toBeNull();
    const other = prodamusConfig({ ...s, prodamus_secret_key: "other" }, true);
    if (!other.ready) throw new Error("not ready");
    expect(parseChargeRef(other, ref)).toBeNull();
    expect(parseChargeRef(cfg, "42")).toBeNull();
  });

  it("адрес формы: только https и хост, путь и хвост отбрасываются", () => {
    expect(normalizeFormUrl("https://shop.payform.ru/some/path?x=1")).toBe(
      "https://shop.payform.ru",
    );
    expect(normalizeFormUrl("http://shop.payform.ru")).toBeNull();
    expect(normalizeFormUrl("localhost")).toBeNull();
  });

  it("подпись как у библиотеки Продамуса: ключи по порядку, строки, «/» экранирован, кириллица как есть", () => {
    const data = { b: 2, a: "x/y", products: [{ price: 10, name: "Набор" }] };
    const json = '{"a":"x\\/y","b":"2","products":[{"name":"Набор","price":"10"}]}';
    expect(prodamusSign(data, "k")).toBe(createHmac("sha256", "k").update(json).digest("hex"));
    // Порядок ключей на входе не важен.
    expect(
      prodamusSign({ products: [{ name: "Набор", price: "10" }], a: "x/y", b: "2" }, "k"),
    ).toBe(prodamusSign(data, "k"));
  });

  it("уведомление: тело в стиле PHP разбирается и подпись Sign сходится; чужой ключ — нет", () => {
    const body =
      "order_id=777&order_num=42-150000-abc&sum=1500.00&currency=rub&payment_status=success" +
      "&products%5B0%5D%5Bname%5D=%D0%97%D0%B0%D0%BA%D0%B0%D0%B7+%2311&products%5B0%5D%5Bprice%5D=1500.00";
    const n = parsePhpForm(body);
    expect(n.products).toEqual([{ name: "Заказ #11", price: "1500.00" }]);
    const sign = prodamusSign(n, "secret");
    expect(verifyProdamusSign(parsePhpForm(body), sign, "secret")).toBe(true);
    expect(verifyProdamusSign(parsePhpForm(body), sign.toUpperCase(), "secret")).toBe(true);
    expect(verifyProdamusSign(parsePhpForm(body), sign, "other")).toBe(false);
    expect(verifyProdamusSign(parsePhpForm(body), null, "secret")).toBe(false);
    // Подправленная сумма — подпись не сходится.
    const forged = parsePhpForm(body.replace("sum=1500.00", "sum=1.00"));
    expect(verifyProdamusSign(forged, sign, "secret")).toBe(false);
  });

  it("оплачено по ответу Продамуса: success — да, иначе нет; сумма уходит в журнал пометкой", () => {
    // Яков 09.10: решает «прошло / не прошло», а не сумма.
    const n = { payment_status: "success", sum: "1500.00", currency: "rub" };
    expect(prodamusOutcome(n)).toBe("paid");
    expect(prodamusOutcome({ ...n, sum: "1.00" })).toBe("paid");
    expect(prodamusOutcome({ ...n, payment_status: "order_canceled" })).toBe("ignore");
    expect(prodamusOutcome({ sum: "1500.00" })).toBe("ignore");
    const charge = { amount: 1500, currency: "RUB" };
    expect(prodamusSumNote(n, charge)).toBeNull();
    expect(prodamusSumNote({ ...n, sum: "1.00" }, charge)).toBe("списано 1.00 RUB");
  });

  it("форма в тенге, оплата картой РФ: sum в тенге, currency=rub — пометка «картой RUB»", () => {
    // Копилка русоведа 09.10, платёж 511523: заказ на 150 ₸, списано 41,98 ₽.
    const n = { payment_status: "success", sum: "150.00", currency: "rub" };
    expect(prodamusOutcome(n)).toBe("paid");
    expect(prodamusSumNote(n, { amount: 150, currency: "KZT" })).toBeNull();
    expect(prodamusCardCurrency(n, "KZT")).toBe("RUB");
    expect(prodamusCardCurrency({ ...n, currency: "kzt" }, "KZT")).toBeNull();
    expect(prodamusCardCurrency({}, "KZT")).toBeNull();
  });

  it("ссылка: форма продавца, заказ, сумма, адрес уведомления и подпись по этим же полям", () => {
    const cfg = prodamusConfig(s, true);
    if (!cfg.ready) throw new Error("not ready");
    const url = new URL(
      buildProdamusLink(cfg, {
        amount: 1500,
        orderId: 42,
        description: "Заказ #11",
        notifyUrl: "https://app.example/api/prodamus/bot",
        successUrl: "https://t.me/shop_bot",
        returnUrl: "https://t.me/shop_bot",
      }),
    );
    expect(url.origin).toBe("https://kopilka.payform.ru");
    const q = parsePhpForm(url.search.slice(1));
    expect(q).toMatchObject({
      do: "pay",
      currency: "rub",
      payments_limit: "1",
      urlNotification: "https://app.example/api/prodamus/bot",
      products: [{ name: "Заказ №11", price: "1500.00", quantity: "1", sku: "42" }],
    });
    expect(parseChargeRef(cfg, q.order_id)).toEqual({ orderId: 42, amount: 1500, currency: "RUB" });
    const { signature, ...signed } = q;
    expect(signature).toBe(prodamusSign(signed, "secret"));
  });
});
