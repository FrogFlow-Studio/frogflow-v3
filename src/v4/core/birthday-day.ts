/** День рождения «MM-DD» без года (143): разбор ввода продавца и показ. Без зависимостей — нужен и в браузере. */

/** «15.03», «15.03.1990», «15/3», «03-15» → «03-15»; несуществующая дата — null (как parseBirthday v3). */
export function parseBirthdayDay(raw: string): string | null {
  const s = raw.trim();
  const iso = /^(\d{2})-(\d{2})$/.exec(s);
  const dm = /^(\d{1,2})[./\s](\d{1,2})(?:[./\s](\d{2,4}))?$/.exec(s);
  let d: number;
  let m: number;
  if (iso) {
    m = Number(iso[1]);
    d = Number(iso[2]);
  } else if (dm) {
    d = Number(dm[1]);
    m = Number(dm[2]);
  } else return null;
  if (m < 1 || m > 12 || d < 1) return null;
  const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
  if (d > max) return null;
  return `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** «03-15» → «15.03» для панели. */
export function showBirthdayDay(md: string): string {
  const [m, d] = md.split("-");
  return `${d}.${m}`;
}
