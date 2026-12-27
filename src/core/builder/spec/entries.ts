import type { BotSpec } from "./schema";

/**
 * Входы в разговор помимо кнопок и переходов: команды, меню, оплата, слова, ссылки, события
 * чужого сервиса, заявка в канал. Один список на проверку, правку и копирование: новый вход,
 * забытый хотя бы в одном из них, терял бы шаги владельца.
 */
export function entryLinks(spec: BotSpec): Array<{ path: string; go: string }> {
  const of = (path: string, list: Record<string, string>) =>
    Object.entries(list).map(([k, go]) => ({ path: `${path}.${k}`, go }));
  const gos = <T extends { go: string }>(list: Record<string, T> | T[] | undefined) =>
    Object.fromEntries(Object.entries(list ?? {}).map(([k, x]) => [k, x.go]));
  return [
    { path: "start", go: spec.start },
    ...of("commands", spec.commands ?? {}),
    ...of("menu.buttons", gos(spec.menu?.buttons)),
    ...(spec.payments ? [{ path: "payments.onPaid", go: spec.payments.onPaid }] : []),
    ...of("words", gos(spec.words)),
    ...(spec.fallback ? [{ path: "fallback", go: spec.fallback }] : []),
    ...of("links", gos(spec.links)),
    ...of("events", gos(spec.events)),
    ...(spec.join ? [{ path: "join", go: spec.join.go }] : []),
  ];
}

export const entrySteps = (spec: BotSpec): string[] => entryLinks(spec).map((l) => l.go);
