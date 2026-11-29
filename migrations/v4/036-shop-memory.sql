-- Память карточки на канале покупателя. Схема только v4.
-- Файлы 001–035 не меняем. На боевую базу этот файл ставит отдельное «да».

alter table v4.buyer_channels
  add column shop_memory jsonb not null default '{}'::jsonb
    check (jsonb_typeof(shop_memory) = 'object'),
  add column shop_rev integer not null default 0 check (shop_rev >= 0);

alter table v4.buyer_channels
  add constraint buyer_channels_shop_memory_size
  check (octet_length(shop_memory::text) <= 4000);

create or replace function v4.load_shop_memory(
  p_bot_id uuid, p_channel text, p_external_id text
) returns table (memory jsonb, rev integer)
language sql stable as $$
  select c.shop_memory, c.shop_rev
  from v4.buyer_channels c
  where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id
$$;

-- Условная запись на номер версии. Второе сохранение той же версии не затирает первое.
create or replace function v4.save_shop_memory(
  p_bot_id uuid, p_channel text, p_external_id text, p_memory jsonb, p_rev integer
) returns table (rev integer, state text)
language plpgsql as $$
declare cur integer;
begin
  if p_memory is null or jsonb_typeof(p_memory) <> 'object'
     or octet_length(p_memory::text) > 4000 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select c.shop_rev into cur
  from v4.buyer_channels c
  where c.bot_id = p_bot_id and c.channel = p_channel and c.external_id = p_external_id
  for update;
  if not found then
    return query select null::integer, 'missing'::text;
    return;
  end if;
  if cur is distinct from p_rev then
    return query select null::integer, 'lost'::text;
    return;
  end if;
  update v4.buyer_channels
     set shop_memory = p_memory, shop_rev = shop_rev + 1
   where bot_id = p_bot_id and channel = p_channel and external_id = p_external_id
     and shop_rev = p_rev;
  return query select p_rev + 1, 'saved'::text;
end $$;

revoke all on function v4.load_shop_memory(uuid, text, text),
  v4.save_shop_memory(uuid, text, text, jsonb, integer)
  from public, anon, authenticated;
grant execute on function v4.load_shop_memory(uuid, text, text),
  v4.save_shop_memory(uuid, text, text, jsonb, integer)
  to service_role, tenant_bot;

-- Проверка (должна вернуть обе функции):
-- select count(*) from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('load_shop_memory', 'save_shop_memory');
