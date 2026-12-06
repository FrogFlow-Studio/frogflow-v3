-- /start с меткой (разбор 06.12, дыра 10): первый источник покупателя и приглашение
-- друга по ссылке t.me/<бот>?start=ref_<telegram id пригласившего>, как v3
-- (channels/telegram/update/start.ts). Схема только v4. Файлы 001–077 не меняются.

alter table v4.buyers add column if not exists first_source text
  check (first_source is null or (first_source <> '' and length(first_source) <= 64));

-- Первый источник пишется один раз: условие на пустое поле, повтор /start не затирает.
create or replace function v4.note_first_source(p_bot_id uuid, p_buyer_id uuid, p_source text)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  update v4.buyers set first_source = left(btrim(p_source), 64)
  where bot_id = p_bot_id and id = p_buyer_id and first_source is null
    and btrim(coalesce(p_source, '')) <> ''
  returning true
$$;

-- Приглашение по ссылке: пригласивший — покупатель этого магазина с тем же адресом
-- канала. Себя не приглашают; уже приглашённого второй раз не переписывают
-- (save_referral, 077: on conflict do nothing). Чужого или неизвестного — false.
create or replace function v4.save_referral_by_channel(
  p_bot_id uuid, p_friend_id uuid, p_channel text, p_external_id text
) returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  referrer uuid;
  wrote integer;
begin
  select c.buyer_id into referrer from v4.buyer_channels c
  where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id;
  if referrer is null or referrer = p_friend_id then return false; end if;
  insert into v4.referrals (bot_id, friend_id, referrer_id)
  values (p_bot_id, p_friend_id, referrer)
  on conflict do nothing;
  get diagnostics wrote = row_count;
  return wrote = 1;
end $$;

revoke all on function v4.note_first_source(uuid, uuid, text) from public, anon, authenticated;
revoke all on function v4.save_referral_by_channel(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function v4.note_first_source(uuid, uuid, text) to service_role, tenant_bot;
grant execute on function v4.save_referral_by_channel(uuid, uuid, text, text) to service_role, tenant_bot;

-- Проверка (должна вернуть 2 и true):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('note_first_source', 'save_referral_by_channel');
-- select exists (select 1 from information_schema.columns
--  where table_schema = 'v4' and table_name = 'buyers' and column_name = 'first_source');
