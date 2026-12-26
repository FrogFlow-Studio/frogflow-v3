/** Больше восьми кнопок в ряду Telegram не принимает. */
export const MAX_IN_ROW = 8;

/**
 * Кнопки по рядам. join — кнопка стоит в одном ряду с прошлой; ни у одной кнопки его нет —
 * ряды по columns, как в прежних описаниях. Общее для движка, отправки, пробы и редактора.
 */
export function buttonRows<T extends { join?: boolean | undefined }>(
  buttons: readonly T[],
  columns = 1,
): T[][] {
  const free = buttons.some((b) => b.join !== undefined);
  const rows: T[][] = [];
  for (const b of buttons) {
    const row = rows.at(-1);
    const fits = free
      ? b.join === true && row && row.length < MAX_IN_ROW
      : row && row.length < columns;
    if (row && fits) row.push(b);
    else rows.push([b]);
  }
  return rows;
}

/** Обратно в список: первая кнопка ряда join: false, остальные true. */
export const flatRows = <T extends { join?: boolean | undefined }>(rows: readonly T[][]): T[] =>
  rows.flatMap((row) => row.map((b, i) => ({ ...b, join: i > 0 })));

type Joined = { join?: boolean | undefined };

/** Ряды в том виде, в каком их хранит описание: пока все кнопки по одной, метки рядов не нужны. */
export const packRows = <T extends Joined>(rows: readonly T[][]): T[] => {
  const full = rows.filter((row) => row.length);
  if (full.some((row) => row.length > 1)) return flatRows(full);
  return full.flat().map((b) => {
    const { join: _, ...bare } = b;
    return bare as T;
  });
};

/** Оставить часть кнопок: сосед убранной не должен перескочить в чужой ряд. */
export const keepButtons = <T extends Joined>(
  buttons: readonly T[],
  keep: (b: T, i: number) => boolean,
): T[] =>
  buttons.some((b) => b.join !== undefined)
    ? packRows(buttonRows(buttons).map((row) => row.filter((b) => keep(b, buttons.indexOf(b)))))
    : buttons.filter(keep);
