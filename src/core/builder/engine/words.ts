/** Слова и фразы, на которые бот отвечает в любом месте разговора. */

const tokens = (text: string) =>
  text
    .toLowerCase()
    .replaceAll("ё", "е")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Опечатки: в коротком слове ни одной, в обычном одна, в длинном две. */
const allowed = (word: string) =>
  /\p{N}/u.test(word) || word.length < 4 ? 0 : word.length < 8 ? 1 : 2;

function close(said: string, word: string): boolean {
  if (said === word) return true;
  const max = allowed(word);
  // Другая первая буква — обычно другое слово, а не опечатка: «сцена» и «цена».
  if (!max || said[0] !== word[0] || Math.abs(said.length - word.length) > max) return false;
  let row = Array.from({ length: word.length + 1 }, (_, i) => i);
  for (let i = 1; i <= said.length; i++) {
    const next = [i];
    for (let j = 1; j <= word.length; j++)
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + (said[i - 1] === word[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[word.length]! <= max;
}

const inside = (all: string[], phrase: string[], same: (a: string, b: string) => boolean) =>
  phrase.length > 0 &&
  all.some((_, i) => phrase.every((w, j) => all[i + j] !== undefined && same(all[i + j]!, w)));

/** Есть ли в сообщении одна из фраз. fuzzy — прощать опечатки. */
export function said(text: string, phrases: string[], fuzzy = true): boolean {
  const all = tokens(text);
  return phrases.some((p) => inside(all, tokens(p), fuzzy ? close : (a, b) => a === b));
}

/** Первый подходящий ответ; точное совпадение важнее похожего. */
export const findWord = <T extends { any: string[] }>(text: string, list: T[]): T | undefined =>
  list.find((w) => said(text, w.any, false)) ?? list.find((w) => said(text, w.any));
