-- Откат v4/085: язык покупателя без языка магазина (как в 035-compass.sql).
create or replace function v4.buyer_language(p_bot_id uuid, p_channel text, p_external_id text)
returns text language sql stable as $$
  select b.language
  from v4.buyer_channels c
  join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
  where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id
$$;
