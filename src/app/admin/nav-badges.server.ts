import type { TenantContext } from "@/core/tenant/resolve.server";
import type { AdminRole } from "@/core/auth/roles";

/**
 * Числа на пунктах меню админки: шапка считает их при каждом переходе, а
 * живое обновление (`adminBadgesFn`) — раз в полминуты, пока вкладка видна.
 * Сбой чтения не роняет меню: где «не известно» честнее нуля — null (бейджа
 * нет), где блок «Ждёт вас» должен сказать о сбое — 0 и имя в `waitingFailed`.
 */
export type NavBadges = {
  homeworkWaiting: number;
  consultantTasksOpen: number | null;
  consultantMediaDemands: number | null;
  chatUnread: number | null;
  ticketsOpen: number;
  newsUnread: number;
  supportUnread: number;
  undelivered: number;
  /** Какие числа «Ждёт вас» не прочитались (в бейджах меню они 0). */
  waitingFailed: string[];
};

export async function navBadges(
  ctx: TenantContext,
  who: { accountant: boolean; role: AdminRole; sells: boolean; pricelist: boolean },
): Promise<NavBadges> {
  const { accountant, role } = who;
  const { consultantWorkspace } = await import("./nav-model");
  const { roleAllows } = await import("@/core/auth/roles");
  const workspace = !accountant && roleAllows(role, "manager") && consultantWorkspace(who);
  const waitingFailed: string[] = [];
  const logged = (what: string) => (e: unknown) => {
    console.error(`[admin:${ctx.tenant.id}] ${what}`, e instanceof Error ? e.message : e);
  };
  const [
    homeworkWaiting,
    consultantTasksOpen,
    consultantMediaDemands,
    chatUnread,
    ticketsOpen,
    newsUnread,
    supportUnread,
    undelivered,
  ] = await Promise.all([
    // Работы учеников на проверке (модуль «Курсы») — бейдж «Домашние задания».
    ctx.tenant.modules.courses && !accountant
      ? import("@/core/courses/homework.server")
          .then(async (m) => m.waitingCount(await m.listHomework(ctx)))
          .catch(() => {
            waitingFailed.push("homework");
            return 0;
          })
      : 0,
    // Открытые задачи консультанта — бейдж «Задачи» рабочего места.
    workspace
      ? import("@/core/consultant/tasks-badge")
          .then((m) => m.openTasksCount(ctx))
          .catch((e) => (logged("бейдж задач")(e), null))
      : null,
    workspace
      ? import("@/core/consultant/pricelist/media-catalog.server")
          .then((m) => m.openMediaDemandsCount(ctx))
          .catch((e) => (logged("бейдж спроса на медиа")(e), null))
      : null,
    // Не «0 непрочитанных», а «не известно»: бейдж не рисуется, сбой — в журнале.
    ctx.tenant.modules.manager_chat && !accountant
      ? import("@/core/chat/chat")
          .then((m) => m.totalUnread(ctx))
          .catch((e) => (logged("бейдж чата")(e), null))
      : 0,
    // Открытые обращения helpdesk — бейдж «Обращения».
    ctx.tenant.modules.helpdesk && !accountant
      ? import("@/core/helpdesk/tickets")
          .then((m) => m.countOpenTickets(ctx))
          .catch(() => {
            waitingFailed.push("tickets");
            return 0;
          })
      : 0,
    // Непрочитанные новости платформы — бейдж «Что нового».
    accountant
      ? 0
      : import("@/core/news/news")
          .then((m) => m.newsUnread(ctx))
          .catch((e) => (logged("бейдж новостей")(e), 0)),
    // Непрочитанные ответы поддержки — бейдж «Поддержка».
    accountant
      ? 0
      : import("@/core/support/support")
          .then((m) => m.supportUnread(ctx))
          .catch((e) => (logged("бейдж поддержки")(e), 0)),
    // Исходящие, не доставленные после всех повторов.
    accountant
      ? 0
      : import("@/core/outbox/outbox")
          .then((m) => m.countUndelivered(ctx))
          .catch(() => {
            waitingFailed.push("undelivered");
            return 0;
          }),
  ]);
  return {
    homeworkWaiting,
    consultantTasksOpen,
    consultantMediaDemands,
    chatUnread,
    ticketsOpen,
    newsUnread,
    supportUnread,
    undelivered,
    waitingFailed: waitingFailed.sort(),
  };
}
