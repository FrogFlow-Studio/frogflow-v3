/**
 * Ссылка оплаченного заказа подписки по классам: `https://t.me/<бот>?start=gs`
 * или `?start=gs_<класс>`. Такой «файл» товара — не файл, а вход в меню
 * класса: выдача показывает кнопку, а не «скачать файл».
 * null — не наша ссылка; "" — без класса (список классов).
 */
export function gradeStartClass(url: string): string | null {
  const m = /^https:\/\/t\.me\/[A-Za-z0-9_]{3,64}\?start=gs(?:_([a-z0-9_-]{1,12}))?$/.exec(
    url.trim(),
  );
  return m ? (m[1] ?? "") : null;
}

/** Ссылка для товара класса: открывает этот класс в боте. */
export function gradeStartLink(username: string, classId: string): string {
  return `https://t.me/${username.replace(/^@/, "")}?start=gs_${classId}`;
}
