import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { prodamusHintText } from "@/channels/telegram/copy";
import { prodamusOrderUrl } from "./payment";
import { prodamusConfig } from "./prodamus";

const ctxWith = (items: { name_snapshot: string; quantity: number }[]) => {
  const db = fakeDb();
  db.tables.order_items = items.map((i, k) => ({ id: `i${k}`, order_id: 4242, ...i }));
  return {
    tenant: { id: "0bac1f86-5231-4e57-838d-2faa44d427e7", modules: { prodamus: true } },
    db,
    appUrl: "https://frogflow.tech",
  } as unknown as TenantContext;
};

const cfg = prodamusConfig(
  {
    prodamus_enabled: "true",
    prodamus_form_url: "https://aa-teach.proeducation.kz",
    prodamus_secret_key: "k".repeat(64),
    prodamus_rate: "3.75",
  },
  true,
);

async function formItemName(ctx: TenantContext): Promise<string> {
  if (!cfg.ready) throw new Error("касса не готова");
  const link = await prodamusOrderUrl(ctx, cfg, {
    orderId: 4242,
    no: 4242,
    due: 213,
    currency: "RUB",
    back: "https://t.me/bot",
  });
  return new URL(link!.url).searchParams.get("products[0][name]") ?? "";
}

describe("название в форме Продамуса (AATeach 06.12)", () => {
  it("в ссылке — название материала и номер заказа, а не одно «Заказ #N»", async () => {
    expect(
      await formItemName(ctxWith([{ name_snapshot: "571. Новогодние брелки", quantity: 1 }])),
    ).toBe("571. Новогодние брелки — заказ #4242");
  });

  it("несколько позиций — через запятую, количество видно; длинный список обрезан до 250 с номером", async () => {
    expect(
      await formItemName(
        ctxWith([
          { name_snapshot: "Брелки", quantity: 2 },
          { name_snapshot: "Открытки", quantity: 1 },
        ]),
      ),
    ).toBe("Брелки ×2, Открытки — заказ #4242");
    const long = await formItemName(
      ctxWith(
        Array.from({ length: 30 }, (_, k) => ({ name_snapshot: `Материал ${k}`, quantity: 1 })),
      ),
    );
    expect(long.length).toBeLessThanOrEqual(250);
    expect(long.endsWith("… — заказ #4242")).toBe(true);
  });

  it("позиций не прочитать — «Заказ #N», ссылка всё равно есть", async () => {
    expect(await formItemName(ctxWith([]))).toBe("Заказ #4242");
  });
});

describe("своя инструкция по оплате", () => {
  it("пусто — наша подсказка; задана — её текст, HTML экранирован", () => {
    expect(prodamusHintText("наша", null)).toBe("наша");
    expect(prodamusHintText("наша", "  ")).toBe("наша");
    expect(prodamusHintText("наша", "Сумму <b>не</b> менять")).toBe(
      "Сумму &lt;b&gt;не&lt;/b&gt; менять",
    );
  });
});
