/** Магазины с открытым разделом «Свой бот» на бесплатной неделе и один без раздела (builder.spec.ts). */
import * as F from "../fixtures.ts";
import type { Row, StubDb } from "../pg-stub.ts";
import { builderRpc } from "../builder-rpc.ts";
import { add, encrypt, hash } from "./util.ts";

export function seedBuilder(db: StubDb, now: string) {
  const trialUntil = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const shops = [
    ...Object.values(F.BUILDER_SHOPS),
    F.BUILDER_OFF,
    ...Object.values(F.BUILDER_BLANK),
    ...Object.values(F.BUILDER_LOGIC),
    ...Object.values(F.BUILDER_FORM),
    F.BUILDER_LIVE,
    ...Object.values(F.BUILDER_COMFORT),
    ...Object.values(F.BUILDER_CLIENTS),
    ...Object.values(F.BUILDER_ROWS),
    ...Object.values(F.BUILDER_PAY),
    ...Object.values(F.BUILDER_LINKS),
    ...Object.values(F.BUILDER_AI),
    ...Object.values(F.BUILDER_FIRST),
  ];
  const withClients = [
    ...Object.values(F.BUILDER_CLIENTS),
    ...Object.values(F.BUILDER_ROWS),
    ...Object.values(F.BUILDER_PAY),
    ...Object.values(F.BUILDER_LINKS),
    ...Object.values(F.BUILDER_AI),
  ] as Array<(typeof shops)[number]>;
  shops.forEach((s, i) => {
    const subscribed = Object.values(F.BUILDER_AI).some((x) => x.id === s.id);
    const linked = Object.values(F.BUILDER_LINKS).some((x) => x.id === s.id);
    add(db, "bots", [
      {
        id: s.id,
        bot_name: s.name,
        status: "active",
        vertical: "digital",
        modules: { shop: true, instagram: linked },
        settings: {
          served_by: "v2",
          default_locale: "ru",
          slug: s.slug,
          telegram: { username: `e2e_builder${i}_bot`, webhook_ok: true },
          admin: { username: s.login, password_hash: hash(F.BUILDER_PASSWORD) },
          billing: {
            plan: linked ? "digital.pro" : "digital.basic",
            ...(subscribed ? {} : { trial_until: trialUntil }),
          },
          ...(linked
            ? {
                zernio: {
                  accounts: [{ id: "acc_yoga", platform: "instagram", username: "yoga_dvor" }],
                },
              }
            : {}),
          builder_on: s !== F.BUILDER_OFF,
          ...(s === F.BUILDER_LIVE || withClients.includes(s)
            ? { builder: { live_version: 1 } }
            : {}),
        },
        paused_message: null,
        owner_telegram_id: 500000960 + i,
        owner_name: "Продавец",
        app_url: null,
        archived_at: null,
        bot_token: encrypt(
          s === F.BUILDER_LIVE ? F.BUILDER_LIVE_TOKEN : `70000096${i}:E2E-builder-token`,
          F.SECRETS_KEY,
        ),
        subscription_plan: "basic",
        subscription_expires_at: subscribed ? "2099-01-01T00:00:00.000Z" : null,
        created_at: now,
      },
    ]);
    add(db, "app_settings", [{ bot_id: s.id, key: "shop_name", value: s.name, updated_at: now }]);
  });

  const ru = (text: string) => ({ ru: text });
  const ask = (text: string, input: string, next: string, more: Row = {}) => ({
    type: "ask",
    text: ru(text),
    input,
    saveAs: input,
    next,
    ...more,
  });
  Object.values(F.BUILDER_ROWS).forEach((x, i) => seedRows(db, x.id, now, 90_000 + i * 100));
  Object.values(F.BUILDER_PAY).forEach((x, i) => seedPay(db, x.id, now, 91_000 + i * 100));
  add(db, "versions", [
    {
      bot_id: F.BUILDER_LIVE.id,
      version: 1,
      spec: {
        specVersion: 1,
        bot: { name: "Студия", languages: ["ru"], defaultLanguage: "ru" },
        start: "form",
        steps: {
          form: { type: "form", text: ru("Заполните анкету"), next: "name" },
          name: ask("Как вас зовут?", "text", "mail"),
          mail: ask("Ваша почта?", "email", "day", { error: ru("Почта нужна для билета.") }),
          day: ask("Когда придёте?", "date", "many", { check: { min: 0 }, skip: true }),
          many: ask("Что подготовить?", "many", "rate", {
            choices: [
              { value: "mat", text: ru("Коврик") },
              { value: "tea", text: ru("Чай") },
            ],
          }),
          rate: ask("Как вам у нас?", "rating", "sure"),
          sure: { type: "review", text: ru("Проверьте ответы"), next: "done" },
          done: { type: "end", text: ru("Спасибо, {text}!") },
        },
      },
      created_at: now,
      created_by: null,
    },
  ]);
  add(db, "conversations", [
    {
      bot_id: F.BUILDER_LIVE.id,
      chat_id: String(F.BUILDER_GUEST),
      lang: "ru",
      waiting: "form",
      mode: "bot",
      vars: {},
      rev: 1,
      updated_at: now,
    },
  ]);

  for (const s of [...Object.values(F.BUILDER_CLIENTS), ...Object.values(F.BUILDER_LINKS)])
    seedClients(db, s.id, now);
  for (const s of Object.values(F.BUILDER_AI)) seedAi(db, s.id, now);
  builderRpc(db);
}

/** Пекарня: в черновике казахских текстов ещё нет, а клиенты уходят на вопросе о телефоне. */
function seedAi(db: StubDb, bot: string, now: string) {
  const ru = (text: string) => ({ ru: text });
  const spec = {
    specVersion: 1,
    bot: { name: "Пекарня", languages: ["ru", "kk"], defaultLanguage: "ru" },
    tables: {},
    start: "hello",
    steps: {
      hello: {
        type: "message",
        text: ru(
          "Здравствуйте! Печём хлеб и торты каждый день, приходите к нам за свежей выпечкой.",
        ),
        buttons: [{ text: ru("Заказать торт"), go: "phone" }],
      },
      phone: {
        type: "ask",
        text: ru("Оставьте телефон"),
        input: "phone",
        saveAs: "phone",
        next: "bye",
      },
      bye: { type: "end", text: ru("Спасибо, перезвоним.") },
    },
  };
  const live = { ...spec, bot: { ...spec.bot, languages: ["ru"] } };
  add(db, "app_settings", [
    { bot_id: bot, key: "ai_balance", value: JSON.stringify({ usd: 5 }), updated_at: now },
    {
      bot_id: bot,
      key: "builder_draft",
      value: JSON.stringify({
        rev: 1,
        busy: null,
        published: null,
        draft: {
          v: 1,
          id: "seeded",
          now,
          description: "",
          phase: "ready",
          questions: [],
          answers: [],
          work: null,
          built: { spec, scenarios: [], auto: true },
          results: [],
          undo: [],
          error: null,
        },
      }),
      updated_at: now,
    },
  ]);
  add(db, "versions", [{ bot_id: bot, version: 1, spec: live, created_at: now, created_by: null }]);
  add(
    db,
    "conversations",
    Array.from({ length: 12 }, (_, i) => ({
      bot_id: bot,
      chat_id: String(500001101 + i),
      lang: "ru",
      waiting: i < 8 ? "phone" : null,
      mode: "bot",
      vars: {
        user: { id: 500001101 + i, name: `Гость ${i + 1}` },
        _since: now,
        _seen: now,
        _path: i < 8 ? "hello,phone" : "hello,phone,bye",
      },
      rev: 1,
      updated_at: now,
    })),
  );
}

/** Студия йоги: клиент ждёт ответа, покупатель, тот, кто бросил анкету, и сам продавец. */
function seedClients(db: StubDb, bot: string, now: string) {
  const ru = (text: string) => ({ ru: text });
  const ago = (hours: number) => new Date(Date.parse(now) - hours * 3_600_000).toISOString();
  const spec = {
    specVersion: 1,
    bot: { name: "Студия йоги", languages: ["ru"], defaultLanguage: "ru" },
    start: "hello",
    commands: { sale: "sale" },
    tags: { regular: "Постоянный", trial: "Пробное занятие" },
    tables: {
      requests: {
        label: ru("Заявки"),
        fields: {
          id: { type: "text", label: ru("Номер") },
          goal: { type: "text", label: ru("Цель") },
        },
      },
    },
    steps: {
      hello: { type: "message", text: ru("Здравствуйте! Это студия йоги."), next: "goal" },
      goal: {
        type: "ask",
        text: ru("Чего хотите от занятий?"),
        input: "text",
        saveAs: "goal",
        next: "phone",
      },
      phone: {
        type: "ask",
        text: ru("Ваш телефон?"),
        input: "phone",
        saveAs: "phone",
        next: "keep",
      },
      keep: { type: "save", table: "requests", values: { goal: "{goal}" }, next: "bye" },
      bye: { type: "end", text: ru("Спасибо, мы вам напишем.") },
      sale: { type: "end", text: ru("Абонемент на месяц: 24 000 ₸.") },
    },
  };
  add(db, "app_settings", [
    {
      bot_id: bot,
      key: "builder_draft",
      value: JSON.stringify({
        rev: 1,
        busy: null,
        published: null,
        draft: {
          v: 1,
          id: "seeded",
          now,
          description: "",
          phase: "ready",
          questions: [],
          answers: [],
          work: null,
          built: { spec, scenarios: [], auto: true },
          results: [],
          undo: [],
          error: null,
        },
      }),
      updated_at: now,
    },
  ]);
  add(db, "versions", [
    {
      bot_id: bot,
      version: 1,
      spec,
      created_at: now,
      created_by: null,
    },
  ]);
  const client = (chat: number, name: string, waiting: string | null, mode: string, vars: Row) => ({
    bot_id: bot,
    chat_id: String(chat),
    lang: "ru",
    waiting,
    mode,
    vars: { user: { id: chat, name }, ...vars },
    rev: 1,
    updated_at: (vars._seen as string | undefined) ?? now,
  });
  add(db, "conversations", [
    client(500001001, "Алия", null, "operator", {
      goal: "Спина после офиса",
      phone: "+77010000001",
      tags: { trial: true },
      _since: ago(30),
      _seen: ago(1),
      _path: "hello,goal,phone,keep,bye",
      _src: "instagram",
    }),
    client(500001002, "Марат", null, "bot", {
      goal: "Растяжка",
      phone: "+77010000002",
      tags: { regular: true },
      _since: ago(200),
      _seen: ago(20),
      _path: "hello,goal,phone,keep,bye",
      _src: "flyer",
      _paid: { n: 1, KZT: 24000 },
    }),
    client(500001003, "Света", "phone", "bot", {
      goal: "Просто попробовать",
      _since: ago(50),
      _seen: ago(50),
      _path: "hello,goal,phone",
      _src: "instagram",
    }),
    client(500001004, "Ерлан", "goal", "bot", {
      _since: ago(60),
      _seen: ago(60),
      _path: "hello,goal",
      _off: true,
    }),
  ]);
  const line = (at: string, data: Row) => ({
    bot_id: bot,
    table_key: "_chat",
    data: { id: "500001001", ...data },
    created_at: at,
  });
  add(
    db,
    "records",
    [
      {
        bot_id: bot,
        table_key: "requests",
        data: { id: "Z-1", chat_id: "500001001", goal: "Спина после офиса" },
        created_at: ago(29),
      },
      line(ago(30), { from: "client", text: "/start" }),
      line(ago(30), {
        from: "bot",
        text: "Здравствуйте! Это студия йоги.\n\nЧего хотите от занятий?",
      }),
      line(ago(29), { from: "client", text: "Спина после офиса" }),
      line(ago(29), { from: "bot", text: "Ваш телефон?", buttons: "Отправить телефон" }),
      line(ago(1), { from: "client", text: "А можно прийти вдвоём с мамой?" }),
      line(ago(1), { from: "client", text: "", kind: "photo", file: "e2e-client-photo" }),
    ].map((r, i) => ({
      id: (Number(bot.at(-1)) || bot.charCodeAt(bot.length - 1)) * 1000 + i,
      ...r,
    })),
  );
}

/** Заявки мастерской: статусы, расчёт, метки, фото от клиента (builder-rows.spec.ts). */
function seedRows(db: StubDb, bot: string, now: string, from: number) {
  const ru = (text: string) => ({ ru: text });
  const option = (value: string, text: string, color: string, say?: string) => ({
    value,
    text: ru(text),
    color,
    ...(say ? { say: ru(say) } : {}),
  });
  const spec = {
    specVersion: 1,
    bot: { name: "Мастерская", languages: ["ru"], defaultLanguage: "ru" },
    start: "name",
    tables: {
      requests: {
        label: ru("Заявки"),
        fields: {
          name: { type: "text", label: ru("Имя") },
          thing: { type: "text", label: ru("Что починить") },
          stage: {
            type: "status",
            label: ru("Статус"),
            options: [
              option("new", "Новая", "blue"),
              option("work", "В работе", "yellow"),
              option("done", "Готово", "green", "{row.name}, готово. Можно забирать!"),
            ],
          },
          hours: { type: "number", label: ru("Часы") },
          rate: { type: "money", label: ru("Цена часа") },
          sum: { type: "calc", label: ru("Сумма"), expr: "{hours} * {rate}" },
          photo: { type: "photo", label: ru("Фото") },
        },
      },
    },
    steps: {
      name: {
        type: "ask",
        text: ru("Как вас зовут?"),
        input: "text",
        saveAs: "name",
        next: "thing",
      },
      thing: {
        type: "ask",
        text: ru("Что починить?"),
        input: "text",
        saveAs: "thing",
        next: "keep",
      },
      keep: {
        type: "save",
        table: "requests",
        values: { name: "{name}", thing: "{thing}" },
        next: "bye",
      },
      bye: { type: "end", text: ru("Приняли, {name}!") },
    },
  };
  add(db, "versions", [{ bot_id: bot, version: 1, spec, created_at: now, created_by: "admin" }]);
  const people: Array<[number, string, Row]> = [
    [500002001, "Алия", { thing: "Молния на куртке", stage: "new", photo: "e2e-client-photo" }],
    [500002002, "Марат", { thing: "Подошва ботинок", stage: "work", hours: 2, rate: 4000 }],
    [500002003, "Света", { thing: "Ремень сумки", stage: "done", hours: 1, rate: 4000 }],
  ];
  add(
    db,
    "conversations",
    people.map(([chat, name]) => ({
      bot_id: bot,
      chat_id: String(chat),
      lang: "ru",
      waiting: null,
      mode: "bot",
      vars: { user: { id: chat, name }, name },
      rev: 1,
      updated_at: now,
    })),
  );
  add(
    db,
    "records",
    people.map(([chat, name, data], i) => ({
      id: from + i,
      bot_id: bot,
      table_key: "requests",
      data: { id: `Z-${i + 1}`, chat_id: String(chat), name, ...data },
      created_at: now,
    })),
  );
}

/** Мастер-класс за перевод: одна оплата Звёздами, одна переводом. */
function seedPay(db: StubDb, bot: string, now: string, from: number) {
  const ru = (text: string) => ({ ru: text });
  const spec = {
    specVersion: 1,
    bot: { name: "Мастер-класс", languages: ["ru"], defaultLanguage: "ru" },
    start: "hello",
    tables: {},
    steps: {
      hello: {
        type: "message",
        text: ru("Мастер-класс по керамике в субботу."),
        buttons: [{ text: ru("Купить место"), go: "pay" }],
      },
      pay: {
        type: "block",
        block: "pay.transfer",
        params: {
          product: "class",
          title: ru("Мастер-класс"),
          amount: 12000,
          currency: "KZT",
          to: "Kaspi +7 701 000 00 00",
        },
        next: "wait",
      },
      wait: { type: "end", text: ru("Проверим оплату и напишем.") },
      paid: { type: "end", text: ru("Оплата пришла. Ждём вас!") },
    },
    payments: { onPaid: "paid", table: "payments" },
  };
  add(db, "versions", [{ bot_id: bot, version: 1, spec, created_at: now, created_by: "admin" }]);
  const people: Array<[number, string, Row]> = [
    [500003001, "Алия", { amount: 250, currency: "XTR", provider: "stars", charge_id: "e2e-star" }],
    [500003002, "Марат", { amount: 12000, currency: "KZT", provider: "kaspi" }],
  ];
  add(
    db,
    "conversations",
    people.map(([chat, name]) => ({
      bot_id: bot,
      chat_id: String(chat),
      lang: "ru",
      waiting: null,
      mode: "bot",
      vars: { user: { id: chat, name } },
      rev: 1,
      updated_at: now,
    })),
  );
  add(
    db,
    "records",
    people.map(([chat, , data], i) => ({
      id: from + i,
      bot_id: bot,
      table_key: "payments",
      data: {
        id: `P-${i + 1}`,
        chat_id: String(chat),
        product: "Мастер-класс",
        status: "paid",
        ...data,
      },
      created_at: now,
    })),
  );
}
