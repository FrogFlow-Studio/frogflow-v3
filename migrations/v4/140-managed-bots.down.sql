-- Откат 140: заявки на бота без BotFather. Созданные боты остаются у продавцов.
drop function if exists v4.release_managed_bot_claim(uuid, bigint);
drop function if exists v4.take_managed_bot_claim(text, bigint, bigint);
drop function if exists v4.claim_managed_bot(uuid, text, bigint);
drop table if exists v4.managed_bot_claims;
