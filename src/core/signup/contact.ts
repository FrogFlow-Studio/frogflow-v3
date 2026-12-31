/**
 * Контакт продавца при самостоятельной регистрации: телефон или Telegram.
 * Без него новичку некому предложить помощь (31.12: из 5 регистраций у двух
 * контакта не было вовсе, у одной — набор символов). null — связаться нельзя.
 */
const PHONE = /^\+?[\d\s()-]+$/;
const TG_USER = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;

export function signupContact(raw: string | undefined): string | null {
  const v = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!v) return null;
  if (PHONE.test(v)) {
    const digits = v.replace(/\D/g, "").length;
    return digits >= 9 && digits <= 15 ? v : null;
  }
  const link = /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([^/?#\s]+)\/?$/i.exec(v);
  const user = link ? link[1]! : v.startsWith("@") ? v.slice(1) : null;
  return user && TG_USER.test(user) ? `@${user}` : null;
}
