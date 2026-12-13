import type { SellerLang } from "../screens/screens";

/**
 * Сумма прописью для счёта и акта (вопрос 10, 13.12): «Двадцать тысяч тенге 00 тиын».
 * Целая часть словами, копейки цифрами — как принято в бухгалтерии РК и РФ.
 * Валюты с названиями: KZT, RUB, USD, EUR, KGS, UZS; иначе — код валюты.
 * До 999 999 999 999 единиц; больше — цифрами.
 */

type Unit = { one: string; few: string; many: string; male: boolean };
type Pair = { main: Unit; sub: Unit };

const m = (one: string, few = one, many = few): Unit => ({ one, few, many, male: true });
const f = (one: string, few = one, many = few): Unit => ({ one, few, many, male: false });

const RU_CUR: Record<string, Pair> = {
  KZT: { main: m("тенге"), sub: m("тиын", "тиына", "тиынов") },
  RUB: { main: m("рубль", "рубля", "рублей"), sub: f("копейка", "копейки", "копеек") },
  USD: { main: m("доллар США", "доллара США", "долларов США"), sub: m("цент", "цента", "центов") },
  EUR: { main: m("евро"), sub: m("евроцент", "евроцента", "евроцентов") },
  KGS: { main: m("сом", "сома", "сомов"), sub: m("тыйын", "тыйына", "тыйынов") },
  UZS: { main: m("сум", "сума", "сумов"), sub: m("тийин", "тийина", "тийинов") },
};
const KK_CUR: Record<string, [string, string]> = {
  KZT: ["теңге", "тиын"],
  RUB: ["рубль", "тиын"],
  USD: ["АҚШ доллары", "цент"],
  EUR: ["еуро", "цент"],
  KGS: ["сом", "тыйын"],
  UZS: ["сум", "тиын"],
};
const EN_CUR: Record<string, [string, string, string, string]> = {
  KZT: ["tenge", "tenge", "tiyn", "tiyn"],
  RUB: ["ruble", "rubles", "kopeck", "kopecks"],
  USD: ["US dollar", "US dollars", "cent", "cents"],
  EUR: ["euro", "euros", "cent", "cents"],
  KGS: ["som", "som", "tyiyn", "tyiyn"],
  UZS: ["sum", "sum", "tiyin", "tiyin"],
};
const UZ_CUR: Record<string, [string, string]> = {
  KZT: ["tenge", "tiyin"],
  RUB: ["rubl", "tiyin"],
  USD: ["AQSH dollari", "sent"],
  EUR: ["yevro", "sent"],
  KGS: ["som", "tiyin"],
  UZS: ["so'm", "tiyin"],
};

function ruPlural(n: number, u: Unit): string {
  const d = n % 10;
  const h = n % 100;
  if (h >= 11 && h <= 14) return u.many;
  if (d === 1) return u.one;
  if (d >= 2 && d <= 4) return u.few;
  return u.many;
}

const RU_ONES_M = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const RU_ONES_F = ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const RU_TEENS = [
  "десять",
  "одиннадцать",
  "двенадцать",
  "тринадцать",
  "четырнадцать",
  "пятнадцать",
  "шестнадцать",
  "семнадцать",
  "восемнадцать",
  "девятнадцать",
];
const RU_TENS = [
  "",
  "",
  "двадцать",
  "тридцать",
  "сорок",
  "пятьдесят",
  "шестьдесят",
  "семьдесят",
  "восемьдесят",
  "девяносто",
];
const RU_HUNDREDS = [
  "",
  "сто",
  "двести",
  "триста",
  "четыреста",
  "пятьсот",
  "шестьсот",
  "семьсот",
  "восемьсот",
  "девятьсот",
];

function ruTriple(n: number, male: boolean): string[] {
  const out: string[] = [];
  const h = Math.floor(n / 100);
  const t = n % 100;
  if (h) out.push(RU_HUNDREDS[h]!);
  if (t >= 10 && t < 20) out.push(RU_TEENS[t - 10]!);
  else {
    if (t >= 20) out.push(RU_TENS[Math.floor(t / 10)]!);
    const o = t % 10;
    if (o) out.push((male ? RU_ONES_M : RU_ONES_F)[o]!);
  }
  return out;
}

const RU_SCALES: Unit[] = [
  f("тысяча", "тысячи", "тысяч"),
  m("миллион", "миллиона", "миллионов"),
  m("миллиард", "миллиарда", "миллиардов"),
];

function ruWords(n: number, male: boolean): string {
  if (n === 0) return "ноль";
  const groups: number[] = [];
  for (let x = n; x > 0; x = Math.floor(x / 1000)) groups.push(x % 1000);
  const out: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]!;
    if (!g) continue;
    if (i === 0) out.push(...ruTriple(g, male));
    else {
      const scale = RU_SCALES[i - 1]!;
      out.push(...ruTriple(g, scale.male), ruPlural(g, scale));
    }
  }
  return out.join(" ");
}

const KK_ONES = ["", "бір", "екі", "үш", "төрт", "бес", "алты", "жеті", "сегіз", "тоғыз"];
const KK_TENS = ["", "он", "жиырма", "отыз", "қырық", "елу", "алпыс", "жетпіс", "сексен", "тоқсан"];
const UZ_ONES = ["", "bir", "ikki", "uch", "to'rt", "besh", "olti", "yetti", "sakkiz", "to'qqiz"];
const UZ_TENS = [
  "",
  "o'n",
  "yigirma",
  "o'ttiz",
  "qirq",
  "ellik",
  "oltmish",
  "yetmish",
  "sakson",
  "to'qson",
];

/** Тюркский порядок: «екі жүз отыз бес», «bir yuz» говорится как «бір жүз» / «bir yuz». */
function turkicWords(
  n: number,
  ones: string[],
  tens: string[],
  hundred: string,
  scales: string[],
  zero: string,
): string {
  if (n === 0) return zero;
  const triple = (x: number): string[] => {
    const out: string[] = [];
    const h = Math.floor(x / 100);
    if (h) out.push(ones[h]!, hundred);
    const t = Math.floor((x % 100) / 10);
    if (t) out.push(tens[t]!);
    const o = x % 10;
    if (o) out.push(ones[o]!);
    return out;
  };
  const groups: number[] = [];
  for (let x = n; x > 0; x = Math.floor(x / 1000)) groups.push(x % 1000);
  const out: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]!;
    if (!g) continue;
    // «мың» без «бір» перед ним: «мың теңге», как пишут в документах.
    if (i === 1 && g === 1) out.push(scales[0]!);
    else out.push(...triple(g), ...(i > 0 ? [scales[i - 1]!] : []));
  }
  return out.join(" ");
}

const EN_ONES = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const EN_TENS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

function enWords(n: number): string {
  if (n === 0) return "zero";
  const triple = (x: number): string => {
    const out: string[] = [];
    const h = Math.floor(x / 100);
    if (h) out.push(`${EN_ONES[h]} hundred`);
    const r = x % 100;
    if (r >= 20) {
      const o = r % 10;
      out.push(o ? `${EN_TENS[Math.floor(r / 10)]}-${EN_ONES[o]}` : EN_TENS[Math.floor(r / 10)]!);
    } else if (r) out.push(EN_ONES[r]!);
    return out.join(" ");
  };
  const scales = ["", "thousand", "million", "billion"];
  const groups: number[] = [];
  for (let x = n; x > 0; x = Math.floor(x / 1000)) groups.push(x % 1000);
  const out: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--)
    if (groups[i]) out.push(`${triple(groups[i]!)}${scales[i] ? ` ${scales[i]}` : ""}`);
  return out.join(" ");
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Сумма в минорных единицах прописью на языке документа. */
export function amountInWords(minor: number, currency: string, lang: SellerLang): string {
  const neg = minor < 0;
  const abs = Math.abs(Math.round(minor));
  const whole = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  const code = currency.toUpperCase();
  if (whole > 999_999_999_999) return `${(abs / 100).toFixed(2)} ${code}`;
  let text: string;
  if (lang === "ru") {
    const c = RU_CUR[code];
    text = c
      ? `${ruWords(whole, c.main.male)} ${ruPlural(whole, c.main)} ${cents} ${ruPlural(abs % 100, c.sub)}`
      : `${ruWords(whole, true)} ${code} ${cents}`;
  } else if (lang === "kk") {
    const c = KK_CUR[code];
    const w = turkicWords(whole, KK_ONES, KK_TENS, "жүз", ["мың", "миллион", "миллиард"], "нөл");
    text = c ? `${w} ${c[0]} ${cents} ${c[1]}` : `${w} ${code} ${cents}`;
  } else if (lang === "uz") {
    const c = UZ_CUR[code];
    const w = turkicWords(whole, UZ_ONES, UZ_TENS, "yuz", ["ming", "million", "milliard"], "nol");
    text = c ? `${w} ${c[0]} ${cents} ${c[1]}` : `${w} ${code} ${cents}`;
  } else {
    const c = EN_CUR[code];
    const w = enWords(whole);
    text = c
      ? `${w} ${whole === 1 ? c[0] : c[1]} ${cents} ${abs % 100 === 1 ? c[2] : c[3]}`
      : `${w} ${code} ${cents}`;
  }
  return `${neg ? "минус " : ""}${cap(text)}`.replace(
    /^минус (.)/,
    (_, ch: string) => `Минус ${ch.toLowerCase()}`,
  );
}

/** НДС «в том числе» из суммы с НДС: ставка 0–30 %, округление до минорной единицы. */
export function vatIncluded(totalMinor: number, ratePercent: number): number {
  if (!(ratePercent > 0)) return 0;
  return Math.round((totalMinor * ratePercent) / (100 + ratePercent));
}

/** Ставка НДС из настройки legal_vat: пусто или неверно — без НДС (null). */
export function parseVatRate(raw: string | null | undefined): number | null {
  const s = (raw ?? "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n <= 30 ? Math.round(n * 100) / 100 : null;
}
