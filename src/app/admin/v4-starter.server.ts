import {
  COURSE_EXAMPLE,
  EXAMPLE_PREFIX,
  NICHE_TEMPLATES,
  SCHOOL_EXAMPLE,
  templateLang,
} from "@/core/templates/niches";
import type { Locale } from "@/core/i18n/locale";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, type V4Db, type V4Result } from "@/v4/core/db";
import { addStarter, publishProduct, type StarterItem } from "@/v4/core/starter";

type Text = Record<Locale, string>;

/**
 * Описание и первый урок примера курса — свои у v4: домашние задания
 * покупатель в чате v4 пока не сдаёт, файлов у урока нет (только ссылка),
 * уроки открываются по слову «уроки» и о новом уроке бот напоминает.
 */
export const V4_COURSE_TEXTS: { daily: Text; weekly: Text; intro: Text } = {
  daily: {
    ru: "Три урока, по одному в день после оплаты. Уроки открываются в боте по слову «уроки», о каждом новом уроке бот напомнит.",
    kk: "Үш сабақ, төлемнен кейін күніне біреуден. Сабақтар ботта «сабақтар» сөзі арқылы ашылады, әр жаңа сабақ туралы бот еске салады.",
    en: "Three lessons, one a day after payment. Lessons open in the bot with the word “lessons”, and the bot reminds you about each new lesson.",
    uz: "Uchta dars, to‘lovdan keyin kuniga bittadan. Darslar botda «darslar» so‘zi bilan ochiladi, har bir yangi dars haqida bot eslatadi.",
  },
  weekly: {
    ru: "Поток стартует через две недели, дальше урок раз в неделю. Уроки открываются в боте по слову «уроки», о каждом новом уроке бот напомнит.",
    kk: "Ағын екі аптадан кейін басталады, одан әрі аптасына бір сабақ. Сабақтар ботта «сабақтар» сөзі арқылы ашылады, әр жаңа сабақ туралы бот еске салады.",
    en: "The cohort starts in two weeks, then one lesson a week. Lessons open in the bot with the word “lessons”, and the bot reminds you about each new lesson.",
    uz: "Oqim ikki haftadan keyin boshlanadi, keyin haftasiga bitta dars. Darslar botda «darslar» so‘zi bilan ochiladi, har bir yangi dars haqida bot eslatadi.",
  },
  intro: {
    ru: "Расскажите, что ученик получит за курс и как проходить уроки. Видео добавьте ссылкой.",
    kk: "Оқушы курстан не алатынын және сабақтарды қалай өтетінін айтыңыз. Бейнені сілтеме ретінде қосыңыз.",
    en: "Tell students what they get from the course and how to take the lessons. Add a video as a link.",
    uz: "O‘quvchi kursdan nima olishini va darslarni qanday o‘tishini ayting. Videoni havola sifatida qo‘shing.",
  },
};

/**
 * Примеры ниши в пустой магазин v4 (137, этап 10.7): те же тексты, что у v3
 * (core/templates/niches), на языке магазина. Категорий в v4 нет. Когда у
 * магазина включены «Курсы», добавляется пример курса (158): три урока по
 * одному в день; у онлайн-школы — с потоком через две недели и уроком раз в
 * неделю. Тарифов «с проверкой ДЗ» у примера нет: проверки ДЗ в чате v4 нет.
 * Цена шаблона — целые деньги валюты магазина.
 */
export function starterItems(
  tenant: Pick<TenantContext["tenant"], "vertical" | "settings" | "modules">,
): StarterItem[] {
  const tpl = NICHE_TEMPLATES[tenant.vertical];
  const lang = templateLang(tenant.settings.default_locale);
  const items: StarterItem[] = tpl.products.map((p) => ({
    title: `${EXAMPLE_PREFIX[lang]}${p.name[lang]}`,
    description: p.description[lang],
    priceMinor: Math.round(p.price * 100),
    physical: p.kind === "physical",
  }));
  if (!tenant.modules?.courses) return items;
  const c = COURSE_EXAMPLE;
  const school = tenant.vertical === "courses";
  const every = school ? 7 : c.everyDays;
  items.push({
    title: `${EXAMPLE_PREFIX[lang]}${c.name[lang]}`,
    description: (school ? V4_COURSE_TEXTS.weekly : V4_COURSE_TEXTS.daily)[lang],
    priceMinor: Math.round(c.price * 100),
    physical: false,
    lessons: c.lessons.map((l, i) => ({
      title: l.title[lang],
      body: (i === 0 ? V4_COURSE_TEXTS.intro : l.text)[lang],
      openDay: i * every,
    })),
    ...(school ? { stream: { title: SCHOOL_EXAMPLE.cohort[lang], inDays: 14 } } : {}),
  });
  return items;
}

export function applyV4Starter(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<number>> {
  const items = starterItems(ctx.tenant);
  // Ниша без примеров (3D-печать, школа без «Курсов»): базу не зовём, панель скажет.
  if (items.length === 0) return Promise.resolve({ ok: true, value: 0 });
  return addStarter(db, ctx.tenant.id, items);
}

export function publishV4Product(
  ctx: Pick<TenantContext, "db" | "tenant">,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean>> {
  return publishProduct(db, ctx.tenant.id, productId);
}
