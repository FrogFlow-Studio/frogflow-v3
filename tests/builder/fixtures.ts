import type { BotSpec } from "@/core/builder/spec";

/** Клуб с оплатой: счёт pay.invoice, после оплаты ссылка в канал. */
export function clubSpec(currency = "XTR", amount: number | string = 250): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Клуб", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "hello",
    steps: {
      hello: {
        type: "message",
        text: { ru: "Месяц в клубе." },
        buttons: [{ text: { ru: "Купить" }, go: "bill" }],
      },
      bill: {
        type: "block",
        block: "pay.invoice",
        params: {
          product: "club",
          title: { ru: "Клуб, 1 месяц" },
          amount,
          currency,
          provider: "freedom",
        },
        next: "wait",
        onFail: "oops",
      },
      wait: { type: "end", text: { ru: "Счёт №{invoice.id} отправлен." } },
      oops: { type: "end", text: { ru: "Не удалось выставить счёт." } },
      paid: {
        type: "block",
        block: "access.invite",
        params: { channel: "-100777", product: "club" },
        next: "thanks",
      },
      thanks: { type: "end", text: { ru: "Добро пожаловать!" } },
    },
    payments: { onPaid: "paid", table: "payments" },
  };
}
