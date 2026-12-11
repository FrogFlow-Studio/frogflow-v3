/**
 * Фильтры разговоров. «У ИИ» при выключенной модели пуст: модель не включаем.
 */
export type TalkRow = { id: string; owner: "seller" | "operator" | "bot"; waiting: boolean };

export function aiTalks(rows: TalkRow[], modelOn: boolean): { rows: TalkRow[]; modelOff: boolean } {
  if (!modelOn) return { rows: [], modelOff: true };
  return { rows: rows.filter((r) => r.owner === "bot"), modelOff: false };
}
