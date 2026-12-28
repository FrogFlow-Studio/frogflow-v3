/**
 * Вкладки «Своего бота». Отдельный лёгкий модуль: маршрут проверяет ими адрес
 * (validateSearch), а всё, что маршрут берёт вне компонента, попадает в общий
 * файл каждой страницы. Из workspace.tsx сюда тянулся весь конструктор и словари
 * админки (главная весила 3,1 МБ, аудит 28.12).
 */
export const TABS = ["scheme", "data", "clients", "mail", "report", "launch"] as const;
export type Tab = (typeof TABS)[number];
