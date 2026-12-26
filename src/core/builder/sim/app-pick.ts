import { bookingFreeDays } from "../engine/blocks/booking";
import type { BotSpec } from "../spec";
import { formSteps, samplePage } from "../spec/answers";
import type { MemoryStore } from "./memory";

/**
 * Что выберет гость в приложении внутри чата, если взять первый доступный вариант: первое
 * свободное место, первое свободное время, первый товар. Нужно проверочным разговорам: без
 * этого обход схемы останавливался бы на схеме зала, календаре и витрине. null — шаг не ждёт
 * приложения или выбрать нечего.
 */
export async function firstAppPick(
  spec: BotSpec,
  store: MemoryStore,
  chatId: string,
  now: Date,
): Promise<string | null> {
  const conv = await store.getConversation(chatId);
  const step = conv?.waiting ? spec.steps[conv.waiting] : undefined;
  if (conv?.waiting && step?.type === "form")
    return JSON.stringify({
      answers: Object.fromEntries(
        formSteps(spec, conv.waiting).map((q) => [q.id, samplePage(q.step, now.toISOString())]),
      ),
    });
  if (!conv || step?.type !== "block") return null;
  const p = step.params ?? {};
  const str = (v: unknown, d: string) => (typeof v === "string" && v ? v : d);

  if (step.block === "booking.slots" && p.calendar === true) {
    const days = await bookingFreeDays({ params: p, conv, store, now, appBase: "app" });
    const day = days[0];
    return day?.times[0] ? JSON.stringify({ date: day.date, time: day.times[0] }) : null;
  }
  if (step.block === "shop.cart" && p.storefront === true) {
    const page = await store.listRecords(str(p.table, "products"), { offset: 0, limit: 200 });
    const item = page.find(({ row }) => typeof row.price === "number" && row.name);
    return item ? JSON.stringify({ items: [{ i: item.id, qty: 1 }] }) : null;
  }
  if (step.block === "seats.pick") {
    if (p.general === true) return JSON.stringify({ count: 1 });
    // Занятое место под любым событием пропускаем: так выбор точно свободен.
    const label = str(p.label, "seat");
    const rows = await store.listRows(str(p.table, "seats"));
    const taken = await store.claimedKeys("seat:");
    const free = rows
      .map((r) => String(r[label] ?? ""))
      .find((l) => l && ![...taken].some((k) => k.endsWith(`:${l}`)));
    return free ? JSON.stringify({ seats: [free] }) : null;
  }
  return null;
}
