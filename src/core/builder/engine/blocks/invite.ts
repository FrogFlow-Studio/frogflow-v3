import type { Lang } from "@/core/builder/spec";
import type { Block, BlockContext } from "../types";

/**
 * «Позвать друга».
 *
 * «invite.link» — кнопка «Поделиться» со ссылкой t.me/<бот>?start=r_<гость>. Друг, который
 * пришёл по ней впервые, запоминается за пригласившим. params:
 *   text   {ru,...} подпись; {invite.count} — сколько друзей уже засчитано
 *   share  {ru,...} текст, который уйдёт другу вместе со ссылкой
 *   button {ru,...} подпись кнопки
 *   table  таблица приглашений, по умолчанию invites
 *
 * «invite.credit» — засчитать гостя тому, кто его позвал. Ставится туда, где приглашение имеет
 * смысл: сразу после старта или после первой оплаты. Засчитывается один раз на гостя (ключ
 * invite:<гость>), строка {referrer, invitee, invitee_name, at} в table. params:
 *   table   таблица приглашений, по умолчанию invites
 *   notify  {ru,...} сообщение пригласившему; {friend.name} — имя друга
 * Не позвали или уже засчитан — шаг просто идёт дальше. Награду за друзей выдаёт продавец по
 * таблице, сам блок ничего не начисляет.
 */
type Text = Partial<Record<Lang, string>>;

/**
 * Кто позвал гостя (chat id друга): ставит движок на /start r_<id> нового гостя. Засчитанное
 * приглашение помечается «+» в начале, чтобы второй /start или вторая оплата его не повторили.
 */
export const INVITED_BY = "_ref";
const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((s) => typeof s === "string");

const TEXT: Record<"link" | "share" | "button" | "notify" | "friend", Text> = {
  friend: { ru: "друг", kk: "досыңыз", uz: "do'stingiz", en: "a friend", ky: "досуңуз" },
  link: {
    ru: "Позовите друзей: отправьте им ссылку на бота. Уже пришли по вашей ссылке: {invite.count}.",
    kk: "Достарыңызды шақырыңыз: оларға ботқа сілтеме жіберіңіз. Сіздің сілтемеңізбен келгені: {invite.count}.",
    uz: "Do'stlaringizni taklif qiling: ularga botga havola yuboring. Havolangiz orqali kelganlar: {invite.count}.",
    en: "Invite your friends: send them a link to the bot. Joined through your link so far: {invite.count}.",
    ky: "Досторуңузду чакырыңыз: аларга ботко шилтеме жөнөтүңүз. Сиздин шилтеме менен келгендер: {invite.count}.",
  },
  share: {
    ru: "Загляни в этого бота:",
    kk: "Мына ботқа кіріп көр:",
    uz: "Bu botga kirib ko'r:",
    en: "Check out this bot:",
    ky: "Бул ботко кирип көр:",
  },
  button: {
    ru: "📨 Поделиться с другом",
    kk: "📨 Доспен бөлісу",
    uz: "📨 Do'st bilan ulashish",
    en: "📨 Share with a friend",
    ky: "📨 Дос менен бөлүшүү",
  },
  notify: {
    ru: "По вашей ссылке пришёл {friend.name}. Спасибо, что позвали!",
    kk: "Сіздің сілтемеңізбен {friend.name} келді. Шақырғаныңызға рахмет!",
    uz: "Havolangiz orqali {friend.name} keldi. Taklif qilganingiz uchun rahmat!",
    en: "{friend.name} joined through your link. Thanks for the invite!",
    ky: "Сиздин шилтеме менен {friend.name} келди. Чакырганыңызга рахмат!",
  },
};

const tableOf = (ctx: BlockContext) =>
  typeof ctx.params.table === "string" ? ctx.params.table : "invites";

/** Сколько друзей засчитано этому гостю. */
async function invitedCount(ctx: BlockContext): Promise<number> {
  let n = 0;
  for (let offset = 0; ; offset += 200) {
    const page = await ctx.store.listRecords(tableOf(ctx), { offset, limit: 200 });
    n += page.filter((r) => r.row.referrer === ctx.conv.chatId).length;
    if (page.length < 200) break;
  }
  return n;
}

export const inviteLink: Block = {
  async run(ctx) {
    if (!ctx.botLink) return "fail";
    const count = await invitedCount(ctx);
    ctx.conv.vars.invite = { count };
    const link = `${ctx.botLink}?start=r_${ctx.conv.chatId}`;
    const share = ctx.t(isText(ctx.params.share) ? ctx.params.share : TEXT.share);
    ctx.effects.messages.push({
      chatId: ctx.conv.chatId,
      text: ctx.t(isText(ctx.params.text) ? ctx.params.text : TEXT.link),
      buttons: [
        {
          text: ctx.t(isText(ctx.params.button) ? ctx.params.button : TEXT.button),
          url: `https://t.me/share/url?${new URLSearchParams({ url: link, text: share })}`,
        },
      ],
    });
    return "next";
  },
};

export const inviteCredit: Block = {
  async run(ctx) {
    const referrer = ctx.conv.vars[INVITED_BY];
    if (typeof referrer !== "string" || !/^\d+$/.test(referrer) || referrer === ctx.conv.chatId)
      return "next";
    // Один раз на гостя: ключ занимается атомарно. «mine» — повтор того же события, чей разговор
    // не успел сохраниться (метки «+» ещё нет): засчитываем, иначе приглашение потерялось бы.
    const r = await ctx.store.claim(`invite:${ctx.conv.chatId}`, ctx.conv.chatId);
    if (r === "taken") return "next";
    ctx.conv.vars[INVITED_BY] = `+${referrer}`;
    const user = ctx.conv.vars.user;
    const friend =
      user && typeof user === "object" && typeof user.name === "string" ? user.name : "";
    ctx.effects.rows.push({
      table: tableOf(ctx),
      row: {
        referrer,
        invitee: ctx.conv.chatId,
        invitee_name: friend,
        at: ctx.now.toISOString(),
      },
    });
    // Имя друга подставляется только в это сообщение и в разговоре не остаётся.
    ctx.conv.vars.friend = { name: friend || ctx.t(TEXT.friend) };
    const text = ctx.t(isText(ctx.params.notify) ? ctx.params.notify : TEXT.notify);
    delete ctx.conv.vars.friend;
    ctx.effects.messages.push({ chatId: referrer, text });
    return "next";
  },
};
