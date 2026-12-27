import type { CatalogEntry } from "./catalog-types";

/**
 * Что помощник не делает совсем и где он спрашивает «Да».
 *
 * Решение Якова 29.11: помощник ничем не ограничен в своей области, «Да» — только
 * в 4 случаях: деньги наружу, рассылка многим, удаление, реквизиты. Остальное он
 * делает сам: серверная функция проверяет роль того, кто пишет, и пишет журнал.
 *
 * Совсем закрыто — то, что выводит помощника из его области или отдаёт секрет:
 * вход и выход, пароли и 2FA, переход в другой магазин, приглашения в команду
 * (ссылка с секретом), ключи API, закрытие всего магазина, сам помощник.
 */

export type ConfirmKind = "money" | "broadcast" | "delete" | "requisites";

const CLOSED_FILES = new Set([
  "admin/admin-auth.functions",
  "admin/api-key.functions",
  // Конструктор платит за свой ИИ сам и запускает бота на клиентов: решает продавец на странице.
  "admin/builder.functions",
  "admin/shop-assistant.functions",
  "operator/operator-auth.functions",
  "operator/operator-assistant.functions",
]);

const CLOSED_NAMES = new Set([
  "switchShopFn",
  "deleteShopFn",
  "restoreShopFn",
  "createStaffInviteFn",
  "staffInviteInfoFn",
  "acceptStaffInviteFn",
  "saveTeamMemberFn",
  "setAdminCredentialsFn",
  "apipayIssueKeyFn",
  "setApipayPartnerKeyFn",
  "takeoutLinkFn",
  // Помощник не поднимает себе дневной предел: это решает оператор руками.
  "setOperatorAssistantLimitFn",
]);

export function isClosed(e: Pick<CatalogEntry, "name" | "file">): boolean {
  return CLOSED_FILES.has(e.file) || CLOSED_NAMES.has(e.name);
}

/**
 * Имена, где по слову в имени «Да» не нужно: удаление и отправка только своего
 * черновика, предпросмотр себе, снятие отметок.
 */
const NO_CONFIRM = new Set([
  "sendAutoPreviewFn",
  "removeStarterFn",
  "removeSellerTodoFn",
  "removePushFn",
  "deleteClientNoteFn",
  "clearConsultantTasksFn",
  "clearPublicReplyFn",
  "sendTestErrorFn",
  "testAlertChannelFn",
  "clearAlertChannelFn",
  "pruneUpsellFn",
]);

/** Явные классы там, где имя не говорит само. */
const EXPLICIT: Record<string, ConfirmKind> = {
  refundOrderFn: "money",
  payPlanFn: "money",
  aiTopupFn: "money",
  recordPaymentFn: "money",
  kaspiInvoicePaidFn: "money",
  addPaymentFn: "money",
  creditInviteFn: "money",
  adjustAiBalanceFn: "money",
  adjustPointsFn: "money",
  apipayPayTariffFn: "money",
  createGiftCertificateFn: "money",
  dispatchCourierFn: "money",
  chatInvoiceFn: "money",
  createInvoiceFn: "money",
  createPlanInvoiceFn: "money",
  invoiceActionFn: "money",
  createBroadcastFn: "broadcast",
  broadcastToOwnersFn: "broadcast",
  announceOfferFn: "broadcast",
  sendCommunityDmFn: "broadcast",
  publishPostFn: "broadcast",
  runBulkFn: "broadcast",
  setServedByBulkFn: "broadcast",
  bulkProductsFn: "delete",
  archiveClientFn: "delete",
  kickChannelStrangerFn: "delete",
  revokeStudentChannelFn: "delete",
  cancelGiftCertificateFn: "delete",
  writeOffFn: "delete",
  savePaymentMethodFn: "requisites",
  setPayoutRequisitesFn: "requisites",
  saveCrmFn: "requisites",
  apipayCreateOrgFn: "requisites",
  apipaySendCashierPhoneFn: "requisites",
  apipayVerifyCashierFn: "requisites",
};

/**
 * Класс «Да» для вызова. Чтение (GET) — никогда. Запись — по явному списку, иначе
 * по слову в имени: лишний вопрос дешевле молча удалённого.
 */
export function confirmKind(e: Pick<CatalogEntry, "name" | "method">): ConfirmKind | null {
  if (e.method === "GET") return null;
  if (EXPLICIT[e.name]) return EXPLICIT[e.name]!;
  if (NO_CONFIRM.has(e.name)) return null;
  if (/requisit|paymentMethod|payout/i.test(e.name)) return "requisites";
  if (/delete|remove|purge|wipe|erase|revoke|unlink|disconnect/i.test(e.name)) return "delete";
  if (/broadcast|^send|notify|announce|mass/i.test(e.name)) return "broadcast";
  if (/refund|pay(?!ment)|topup|withdraw|credit|charge/i.test(e.name)) return "money";
  return null;
}

/** Все имена и модули из списков выше — тест сверяет, что они есть в каталоге. */
export const POLICY_NAMES = [...CLOSED_NAMES, ...NO_CONFIRM, ...Object.keys(EXPLICIT)];
export const POLICY_FILES = [...CLOSED_FILES];
