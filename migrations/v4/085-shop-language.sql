-- Язык покупателя по умолчанию — язык магазина (разбор 06.12, 9.11). До сих пор
-- неизвестный покупатель или покупатель без языка получал первую карточку
-- по-русски даже у магазина в Узбекистане или Казахстане с другим языком
-- (v4.shops.default_lang есть с 021). Схема только v4, строки не меняются.

create or replace function v4.buyer_language(p_bot_id uuid, p_channel text, p_external_id text)
returns text language sql stable as $$
  select coalesce(
    (select nullif(b.language, '')
       from v4.buyer_channels c
       join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
      where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id),
    (select s.default_lang from v4.shops s where s.bot_id = p_bot_id))
$$;

-- Проверка (должна вернуть язык магазина для незнакомого чата):
-- select v4.buyer_language('<bot_id>', 'telegram', 'нет-такого');
