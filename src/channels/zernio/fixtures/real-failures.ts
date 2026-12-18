/**
 * Настоящие ответы Zernio, снятые из журнала ошибок Vercel (17–18.12.2026).
 * Тесты разбора и выдачи берут отказ отсюда, а не придумывают поля: так
 * поймали, что подкод окна Instagram приходит в `subcode`, а не в
 * `error_subcode` (заказ 8186 Educational Bot — шесть попыток выдачи с
 * «проверьте файлы товаров» вместо страницы заказа).
 */
export const IG_WINDOW_CLOSED_403 = {
  status: 403,
  body: '{"error":"Meta only allows replies within 24 hours of the person\'s last message, and that window has closed for this conversation (Meta subcode 2534022). It is not tied to time of day or the profile timezone. The person has to message this account again to reopen it. Meta says: \\"This message is sent outside of allowed window.\\"","type":"platform_error","code":"platform_api_error","platform":"instagram","platformError":{"code":10,"subcode":2534022,"fbtraceId":"A0-5rT0WSdHi3fUWSCKYIKs","type":"IGApiException"}}',
};

export const CONVERSATION_NOT_FOUND_404 = {
  status: 404,
  body: '{"error":"Conversation not found. Use the conversation id from the list conversations endpoint.","code":"CONVERSATION_NOT_FOUND"}',
};
