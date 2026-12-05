/**
 * Меню оператора: шесть разделов пульта. Сигналы v4 живут внутри «Пульта»,
 * второго входа с тем же списком нет. Переезд флаг не пишет.
 */
import type { LinkProps } from "@tanstack/react-router";

export type OperatorMenuItem = {
  to: NonNullable<LinkProps["to"]>;
  label: string;
  /** true — активен только на точном совпадении пути (главная «Клиенты»). */
  exact?: boolean;
  /** Сюда ставится число заявок на модули. */
  badge?: "requests";
};

export type OperatorMenuGroup = {
  id: "desk" | "shops" | "move" | "money" | "support" | "market";
  title: string;
  items: OperatorMenuItem[];
};

export const OPERATOR_MENU: OperatorMenuGroup[] = [
  {
    id: "desk",
    title: "Пульт",
    items: [
      { to: "/operator/v4-attention", label: "Пульт" },
      { to: "/operator", label: "Сводка", exact: true },
      { to: "/operator/health", label: "Здоровье платформы" },
      { to: "/operator/crons", label: "Кроны" },
    ],
  },
  {
    id: "shops",
    title: "Магазины",
    items: [
      { to: "/operator/clients", label: "Магазины", exact: true },
      { to: "/operator/clients/new", label: "Подключить клиента" },
      { to: "/operator/log", label: "Журнал действий" },
      { to: "/operator/settings", label: "Настройки платформы" },
    ],
  },
  {
    id: "move",
    title: "Переезд",
    items: [{ to: "/operator/v4-move", label: "Переезд" }],
  },
  {
    id: "money",
    title: "Деньги платформы",
    items: [
      { to: "/operator/v4-money", label: "Книги" },
      { to: "/operator/revenue", label: "Выручка" },
      { to: "/operator/renewals", label: "Продления" },
      { to: "/operator/partners", label: "Партнёры" },
    ],
  },
  {
    id: "support",
    title: "Поддержка и продажи",
    items: [
      { to: "/operator/v4-support", label: "Очередь" },
      { to: "/operator/leads", label: "Лиды" },
      { to: "/operator/requests", label: "Заявки на модули", badge: "requests" },
      { to: "/operator/support", label: "Поддержка" },
      { to: "/operator/broadcast", label: "Сообщение владельцам" },
    ],
  },
  {
    id: "market",
    title: "Маркет",
    items: [
      { to: "/operator/market-collections", label: "Подборки" },
      { to: "/operator/market-stats", label: "Цифры витрины" },
      { to: "/operator/market-reports", label: "Жалобы на магазины" },
    ],
  },
];

export function operatorMenuItems(): OperatorMenuItem[] {
  return OPERATOR_MENU.flatMap((g) => g.items);
}
