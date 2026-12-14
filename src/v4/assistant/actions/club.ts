import { str, productByTitle, type AssistantAction } from "./kit";

/** Клуб: кто ведёт его чаты (основной и VIP-бот), только чтение. */
export const CLUB_ACTIONS: AssistantAction[] = [
  {
    name: "club_bots",
    description:
      "Кто ведёт чаты клуба (по точному названию товара-клуба): main — основной бот, vip — VIP-бот, если подключён (пишет тем, кому основной написать не может: без кнопок, со ссылкой в основной бот). chats — чат клуба и чаты потоков; для каждого бота admin (админ с правом приглашать и банить), not_admin или unknown (Telegram не ответил), none — VIP-бота нет. Отвечает на «кто из клуба не получит ссылку или напоминание»: если ни один бот не админ, ссылки и исключение не сработают.",
    input: {
      type: "object",
      properties: { product_title: { type: "string" } },
      required: ["product_title"],
    },
    minRole: "viewer",
    write: false,
    module: "courses",
    run: async (ctx, input) => {
      const title = str(input.product_title);
      if (!title) return { ok: false, reason: "bad_input" };
      if (!ctx.services?.clubBots) return { ok: false, reason: "not_connected" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      return { ok: true, data: await ctx.services.clubBots(found.product.id) };
    },
  },
];
