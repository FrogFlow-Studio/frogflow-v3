import { z } from "zod/v4";

/** Языки, на которых может говорить бот. */
export const LANGUAGES = ["ru", "kk", "uz", "en", "ky"] as const;
export const Lang = z.enum(LANGUAGES);
export type Lang = z.infer<typeof Lang>;

/** Текст на нескольких языках. Какие языки обязательны, проверяет validateSpec. */
export const LocalText = z.partialRecord(Lang, z.string());
export type LocalText = z.infer<typeof LocalText>;

export const Id = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,39}$/, "id: латиница в нижнем регистре, цифры, _");

export const FieldType = z.enum([
  "text",
  "number",
  "money",
  "phone",
  "date",
  "datetime",
  "bool",
  "ref",
  /** Путь строки: «новая», «в работе», «готово». */
  "status",
  /** Один вариант из списка. */
  "list",
  /** Несколько меток сразу. */
  "tag",
  "link",
  "photo",
  "file",
  /** Считается сам из других столбцов строки. */
  "calc",
]);
export type FieldType = z.infer<typeof FieldType>;

export const Field = z.object({
  type: FieldType,
  label: LocalText,
  required: z.boolean().optional(),
  /** Для type = "ref": на какую таблицу ссылается поле. */
  ref: Id.optional(),
  /**
   * Для status, list и tag: варианты. В строке лежит value. Первый статус получает новая строка;
   * say — что бот напишет клиенту, когда его строку перевели сюда, {row.поле} — её столбцы.
   */
  options: z
    .array(
      z.object({
        value: z.string().regex(/^[a-z0-9_]{1,40}$/),
        text: LocalText,
        color: z.enum(["gray", "blue", "green", "yellow", "red"]).optional(),
        say: LocalText.optional(),
      }),
    )
    .min(1)
    .max(30)
    .optional(),
  /** Для type = "calc": формула над столбцами этой же строки, например {price} * {qty}. */
  expr: z.string().min(1).max(300).optional(),
});
export type Field = z.infer<typeof Field>;

export const Table = z.object({
  label: LocalText,
  fields: z.record(Id, Field),
  /** Начальные строки, например услуги и цены из описания владельца. */
  rows: z.array(z.record(Id, z.union([z.string(), z.number(), z.boolean(), z.null()]))).optional(),
});
export type Table = z.infer<typeof Table>;

/**
 * Простое условие над переменными разговора: {var} op value. field — столбец выбранной строки,
 * метка (var: tags), счётчик (var: calc), время (var: now). has — слово внутри ответа.
 */
export const Condition = z.object({
  var: Id,
  field: Id.optional(),
  op: z.enum(["eq", "ne", "gt", "gte", "lt", "lte", "has", "set", "unset"]),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
});
export type Condition = z.infer<typeof Condition>;

/** Кнопка под сообщением. Действие одно: go, back, url, app, copy или share. */
export const Button = z.object({
  text: LocalText,
  go: Id.optional(),
  /** Туда, откуда клиент пришёл: к прошлому сообщению с кнопками. */
  back: z.literal(true).optional(),
  url: z.url().optional(),
  /** Страница внутри Telegram. Только https: другого Telegram не откроет. */
  app: z.url({ protocol: /^https$/ }).optional(),
  /** Этот текст Telegram скопирует клиенту в буфер. */
  copy: LocalText.optional(),
  /** Поделиться ботом: клиент выбирает чат, туда уйдёт этот текст со ссылкой на бота. */
  share: LocalText.optional(),
  /** Вместе с go: запомнить, что клиент нажал. value — код для условий, клиент его не видит. */
  set: z.object({ as: Id, value: z.string().regex(/^[a-z0-9_]{1,16}$/) }).optional(),
  /** Показывать, только когда условие верно. */
  when: Condition.optional(),
  /** В одном ряду с прошлой кнопкой. Если есть хоть у одной, columns не действует. */
  join: z.boolean().optional(),
  /** Цвет кнопки в Telegram: синяя, зелёная, красная. */
  style: z.enum(["primary", "success", "danger"]).optional(),
  /** Номер эмодзи Telegram Premium перед подписью; нужен Premium у владельца бота. */
  icon: z
    .string()
    .regex(/^\d{5,30}$/)
    .optional(),
});
export type Button = z.infer<typeof Button>;

/** Постоянное меню под полем ввода: доступно на любом шаге. */
export const Menu = z.object({
  /** Строка, с которой меню приходит, когда сесть на обычное сообщение ему нельзя. */
  text: LocalText,
  buttons: z
    .array(z.object({ text: LocalText, go: Id, join: z.boolean().optional() }))
    .min(1)
    .max(12),
  /** Подсказка в пустом поле ввода. */
  hint: LocalText.optional(),
});
export type Menu = z.infer<typeof Menu>;

/**
 * Файл к сообщению: ссылка https или загруженный владельцем файл «upload:<где>/<ключ>».
 * voice — голосовое, video_note — кружок, audio — песня или запись, animation — GIF.
 */
export const Media = z.object({
  kind: z.enum(["photo", "video", "document", "voice", "video_note", "audio", "animation"]),
  url: z.url({ protocol: /^(https?|upload)$/, hostname: /.*/ }),
  /** Имя, под которым клиент увидит документ. */
  name: z.string().min(1).max(100).optional(),
});
export type Media = z.infer<typeof Media>;

/** Клиент остановился здесь и молчит: через столько минут один раз выполнить шаг run. */
export const Nudge = z.object({
  minutes: z.number().int().min(1).max(43_200),
  run: Id,
});
export type Nudge = z.infer<typeof Nudge>;

const MessageStep = z.object({
  type: z.literal("message"),
  text: LocalText,
  media: Media.optional(),
  /** Альбом: от 2 до 10 фото и видео одним сообщением. */
  album: z
    .array(
      z.object({
        kind: z.enum(["photo", "video"]),
        url: Media.shape.url,
        /** Подпись под этим кадром. Без подписей текст сообщения встанет под весь альбом. */
        caption: LocalText.optional(),
      }),
    )
    .min(2)
    .max(10)
    .optional(),
  buttons: z.array(Button).max(12).optional(),
  /** Сколько кнопок в ряд. */
  columns: z.number().int().min(1).max(4).optional(),
  /** Пришли по кнопке: открыть на месте нажатого сообщения, а не слать новое. */
  replace: z.boolean().optional(),
  /** Сколько секунд показывать «печатает…» перед сообщением. */
  typing: z.number().int().min(1).max(5).optional(),
  /** Закрепить сообщение вверху переписки. */
  pin: z.boolean().optional(),
  /** Удалить через столько минут. Telegram удаляет сообщения не старше 48 часов. */
  deleteAfter: z.number().int().min(1).max(2820).optional(),
  nudge: Nudge.optional(),
  next: Id.optional(),
});

/** Точка на карте отдельным сообщением; с title и address это место с названием. */
const PlaceStep = z.object({
  type: z.literal("place"),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  title: LocalText.optional(),
  address: LocalText.optional(),
  next: Id.optional(),
});

/** Карточка контакта: клиент сохраняет номер в телефон одним нажатием. */
const ContactStep = z.object({
  type: z.literal("contact"),
  phone: z.string().regex(/^\+?[0-9][0-9 ()-]{5,24}$/),
  name: z.string().min(1).max(64),
  next: Id.optional(),
});

/**
 * Карточки с листанием: одно сообщение, кнопки «‹ 2 из 5 ›» меняют его на месте. Карточки свои
 * (items) или строки таблицы (from): тогда text видит строку под именем saveAs, а photo — столбец.
 */
const CardsStep = z.object({
  type: z.literal("cards"),
  /** Текст карточки для строки таблицы, например «{service.name}: {service.price} ₸». */
  text: LocalText.optional(),
  from: Id.optional(),
  photo: Id.optional(),
  items: z
    .array(
      z.object({
        value: z.string().regex(/^[a-z0-9_]{1,16}$/),
        text: LocalText,
        photo: Media.shape.url.optional(),
      }),
    )
    .min(1)
    .max(30)
    .optional(),
  /** Кнопка под карточкой; нажатие запоминает карточку в saveAs и ведёт в next. */
  choose: LocalText.optional(),
  saveAs: Id,
  nudge: Nudge.optional(),
  next: Id.optional(),
  empty: Id.optional(),
});

/** Чего ждёт вопрос. many — несколько вариантов галочками, photos — несколько фото. */
export const ASK_INPUTS = [
  "text",
  "number",
  "phone",
  "email",
  "iin",
  "date",
  "time",
  "period",
  "choice",
  "many",
  "rating",
  "location",
  "photo",
  "photos",
  "file",
  "voice",
  "video",
] as const;

const AskStep = z.object({
  type: z.literal("ask"),
  text: LocalText,
  /**
   * phone показывает кнопку «Поделиться номером» (написать номер тоже можно),
   * location — кнопку «Отправить место», photo ждёт фото.
   */
  input: z.enum(ASK_INPUTS),
  /** Для phone: принимать только собственный номер клиента, подтверждённый Telegram. */
  own: z.boolean().optional(),
  choices: z.array(z.object({ value: z.string(), text: LocalText })).optional(),
  /**
   * Границы ответа. min и max: у текста знаки, у числа само число, у даты дни от сегодня
   * (0 — не раньше сегодня), у времени часы, у галочек и фото сколько штук.
   * like — образец: 0 цифра, A буква, * любой знак, остальное как написано («KZ 000 AAA»).
   */
  check: z
    .object({
      min: z.number().optional(),
      max: z.number().optional(),
      like: z.string().min(1).max(40).optional(),
    })
    .optional(),
  /** Что бот скажет, когда ответ не подошёл; без него скажет сам. */
  error: LocalText.optional(),
  /** Для date: календарь кнопками. Написать дату словами тоже можно. */
  calendar: z.boolean().optional(),
  /** Для rating: до скольких баллов, по умолчанию 5. */
  scale: z.union([z.literal(5), z.literal(10)]).optional(),
  /** Кнопка «Назад» к прошлому вопросу. */
  back: z.boolean().optional(),
  /** Кнопка «Пропустить». */
  skip: z.boolean().optional(),
  /** Клиент уже отвечал: не спрашивать снова. Ответ переживает и новый /start. */
  known: z.boolean().optional(),
  saveAs: Id,
  nudge: Nudge.optional(),
  next: Id,
});

/** Итог анкеты: вопросы с ответами, «Всё верно» и «Изменить» любой из них. */
const ReviewStep = z.object({
  type: z.literal("review"),
  text: LocalText,
  /** Подпись кнопки согласия, по умолчанию «Всё верно». */
  ok: LocalText.optional(),
  nudge: Nudge.optional(),
  next: Id,
});

/** Вопросы, которые идут следом, одной страницей внутри Telegram. Можно ответить и в чате. */
const FormStep = z.object({
  type: z.literal("form"),
  text: LocalText,
  /** Подпись кнопки, которая открывает страницу. */
  button: LocalText.optional(),
  nudge: Nudge.optional(),
  next: Id,
});

/** Родной опрос Telegram; с correct это викторина с правильным ответом. */
const PollStep = z.object({
  type: z.literal("poll"),
  text: LocalText,
  options: z
    .array(z.object({ value: z.string(), text: LocalText }))
    .min(2)
    .max(12),
  /** Номер правильного ответа, с нуля. */
  correct: z.number().int().min(0).optional(),
  explanation: LocalText.optional(),
  saveAs: Id,
  nudge: Nudge.optional(),
  next: Id,
});

const PickStep = z.object({
  type: z.literal("pick"),
  text: LocalText,
  from: Id,
  label: Id,
  saveAs: Id,
  nudge: Nudge.optional(),
  next: Id,
  empty: Id.optional(),
});

const BranchStep = z.object({
  type: z.literal("branch"),
  if: Condition,
  then: Id,
  else: Id,
});

/** Сколько веток у развилки и сколько условий в одной ветке. */
export const MAX_CASES = 10;

/** Несколько веток: идём в первую, чьи условия верны. */
const ChooseStep = z.object({
  type: z.literal("choose"),
  cases: z
    .array(
      z.object({
        /** Верны все условия или хватит любого. */
        mode: z.enum(["all", "any"]).default("all"),
        if: z.array(Condition).min(1).max(MAX_CASES),
        go: Id,
      }),
    )
    .min(1)
    .max(MAX_CASES),
  else: Id,
});

/** Случайная ветка. share — доля: 80 и 20 значит четыре клиента из пяти идут в первую. */
const RandomStep = z.object({
  type: z.literal("random"),
  options: z
    .array(z.object({ share: z.number().int().min(1).max(100), go: Id }))
    .min(2)
    .max(MAX_CASES),
});

/** Поставить или снять метки клиента. Живут, пока их не снимут, /start их не трогает. */
const TagStep = z.object({
  type: z.literal("tag"),
  add: z.array(Id).max(20).optional(),
  remove: z.array(Id).max(20).optional(),
  next: Id,
});

/** Посчитать и положить в счётчик клиента: «{calc.score} + 10». */
const CalcStep = z.object({
  type: z.literal("calc"),
  set: Id,
  expr: z.string().min(1).max(300),
  next: Id,
});

/** Пройти общий кусок схемы от шага run и, когда он кончится (шаг end), вернуться в next. */
const CallStep = z.object({
  type: z.literal("call"),
  run: Id,
  next: Id,
});

const SaveStep = z.object({
  type: z.literal("save"),
  table: Id,
  /** Значения полей: шаблон со ссылками на переменные, например "{name}". */
  values: z.record(Id, z.string()),
  next: Id,
});

const NotifyOwnerStep = z.object({
  type: z.literal("notify_owner"),
  text: LocalText,
  /** Переменная с фото от клиента (ask, input: photo): приложить к записке. */
  photo: Id.optional(),
  next: Id,
});

const HandoffStep = z.object({
  type: z.literal("handoff"),
  text: LocalText,
});

const BlockStep = z.object({
  type: z.literal("block"),
  block: z.string().regex(/^[a-z_]+\.[a-z_]+$/),
  params: z.record(z.string(), z.unknown()).optional(),
  nudge: Nudge.optional(),
  next: Id.optional(),
  onFail: Id.optional(),
});

/**
 * Отложенный запуск шага для этого же пользователя: напоминание за сутки до записи,
 * сообщение через 3 дня после покупки. at — шаблон с датой ISO ("{booking.starts_at}") или "now".
 */
const ScheduleStep = z.object({
  type: z.literal("schedule"),
  at: z.string(),
  /** Сдвиг от at в минутах: -1440 = за сутки до. */
  offsetMinutes: z.number().int().default(0),
  /** Во сколько по времени владельца: ближайшее такое время после at. */
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  /** Вместе с time: день недели, 1 — понедельник. */
  weekday: z.number().int().min(1).max(7).optional(),
  /** Повторять. times — сколько раз всего; без него — пока не отменят. */
  repeat: z.enum(["day", "week", "month"]).optional(),
  times: z.number().int().min(1).max(365).optional(),
  run: Id,
  /** Ключ задачи у этого пользователя; повторное планирование с тем же ключом заменяет задачу. */
  key: z
    .string()
    .regex(/^[a-z0-9_{}.:-]{1,80}$/)
    .optional(),
  next: Id,
});

const UnscheduleStep = z.object({
  type: z.literal("unschedule"),
  key: z.string().regex(/^[a-z0-9_{}.:-]{1,80}$/),
  next: Id,
});

const EndStep = z.object({
  type: z.literal("end"),
  text: LocalText.optional(),
});

export const Step = z.discriminatedUnion("type", [
  MessageStep,
  PlaceStep,
  ContactStep,
  CardsStep,
  AskStep,
  ReviewStep,
  FormStep,
  PollStep,
  PickStep,
  BranchStep,
  ChooseStep,
  RandomStep,
  TagStep,
  CalcStep,
  CallStep,
  SaveStep,
  NotifyOwnerStep,
  HandoffStep,
  BlockStep,
  ScheduleStep,
  UnscheduleStep,
  EndStep,
]);
export type Step = z.infer<typeof Step>;
export type StepType = Step["type"];

export const Schedule = z.object({
  block: z.string().regex(/^[a-z_]+\.[a-z_]+$/),
  params: z.record(z.string(), z.unknown()).optional(),
});
export type Schedule = z.infer<typeof Schedule>;

export const BotSpec = z.object({
  specVersion: z.literal(1),
  bot: z.object({
    name: z.string().min(1).max(64),
    languages: z.array(Lang).min(1),
    defaultLanguage: Lang,
  }),
  tables: z.record(Id, Table).default({}),
  start: Id,
  steps: z.record(Id, Step),
  /** Команды меню Telegram: команда → шаг. */
  commands: z.record(z.string().regex(/^[a-z0-9_]{1,32}$/), Id).optional(),
  menu: Menu.optional(),
  /** Метки и счётчики клиентов: ключ и название, которое видит владелец. */
  tags: z.record(Id, z.string().min(1).max(40)).optional(),
  counters: z.record(Id, z.string().min(1).max(40)).optional(),
  /** Ответ на слово или фразу в любом месте разговора, опечатки прощаются. */
  words: z
    .array(z.object({ any: z.array(z.string().min(1).max(60)).min(1).max(20), go: Id }))
    .max(50)
    .optional(),
  /** Шаг, когда бот не понял написанное. */
  fallback: Id.optional(),
  /** Помощь ИИ за счёт владельца: понимать свободную фразу и голосовые. */
  ai: z.object({ understand: z.boolean().optional(), hear: z.boolean().optional() }).optional(),
  /** Разный старт по ссылке t.me/<бот>?start=<код>: свой шаг и метка. */
  links: z
    .record(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), z.object({ go: Id, tag: Id.optional() }))
    .optional(),
  /** События чужого сервиса: код из запроса, свой шаг и поля, которые владелец ждёт в data. */
  events: z
    .array(
      z.object({
        code: z.string().regex(/^[a-z0-9_-]{1,40}$/),
        go: Id,
        fields: z.array(Id).max(10).optional(),
      }),
    )
    .max(50)
    .optional(),
  /** Человек попросился в закрытый канал или группу: бот пишет ему и решает сам. */
  join: z.object({ go: Id }).optional(),
  /** Бот в группе: приветствие новичков, проверка «не робот», ответы на слова. */
  group: z
    .object({
      welcome: LocalText.optional(),
      check: z.boolean().optional(),
      answers: z
        .array(
          z.object({ any: z.array(z.string().min(1).max(60)).min(1).max(20), text: LocalText }),
        )
        .max(50)
        .optional(),
    })
    .optional(),
  schedules: z.array(Schedule).optional(),
  /**
   * Оплаты. Событие оплаты приходит от адаптера эквайера только после подтверждения
   * (проверенная подпись вебхука); движок записывает его в журнал и запускает onPaid.
   */
  payments: z.object({ onPaid: Id, table: Id.default("payments") }).optional(),
  /** Названия шагов и заметки владельца себе. Клиент их не видит, движок не читает. */
  notes: z
    .record(
      Id,
      z.object({ name: z.string().max(60).optional(), text: z.string().max(500).optional() }),
    )
    .optional(),
  /** Где шаг стоит на карте, если его сдвинули. */
  map: z
    .record(Id, z.object({ x: z.number().min(0).max(20_000), y: z.number().min(0).max(20_000) }))
    .optional(),
});
export type BotSpec = z.infer<typeof BotSpec>;
