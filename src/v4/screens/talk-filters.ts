/**
 * Фильтры разговоров. «У ИИ» при выключенной модели пуст: модель не включаем.
 */
export type TalkRow = { id: string; owner: "seller" | "operator" | "bot"; waiting: boolean };

export function waitingTalks(rows: TalkRow[]): TalkRow[] {
  return rows.filter((r) => r.waiting && r.owner === "seller");
}

export function mineTalks(rows: TalkRow[], seller: string): TalkRow[] {
  return rows.filter((r) => r.owner === "seller" && r.id.startsWith(`${seller}:`));
}

export function aiTalks(rows: TalkRow[], modelOn: boolean): { rows: TalkRow[]; modelOff: boolean } {
  if (!modelOn) return { rows: [], modelOff: true };
  return { rows: rows.filter((r) => r.owner === "bot"), modelOff: false };
}

/** Массовое напоминание многим спрашивает «да». Одному — нет. */
export function needsRemindConfirm(count: number): boolean {
  return count > 1;
}

/** Что видит роль. Тариф и реквизиты менеджеру закрыты, куратор чужие деньги не видит, склад рассылку не запускает, бухгалтер без имён. */
export function staffDesk(duty: "manager" | "curator" | "warehouse" | "accountant") {
  if (duty === "manager")
    return { talks: true, orders: true, billing: false, paymentDetails: false, broadcast: true };
  if (duty === "curator") return { courses: true, students: true, money: false };
  if (duty === "warehouse") return { fulfill: true, stock: true, broadcast: false };
  return { buyerNames: false, talks: false, orders: true };
}
