-- Файлы, фото и курсы из панели v4 (разбор 06.12, дыра 15). До сих пор файлы
-- товара (009) и фото (019) писал только скрипт переноса, а курс продавца (002,
-- fx_rates) не писал никто: новый цифровой товар продавался без файла, а
-- покупатель из другой страны получал «недоступно». Схема только v4.
-- Удалять строки нельзя (решение 2), поэтому снятый файл получает removed_at.

alter table v4.product_files add column if not exists removed_at timestamptz;

-- Что выдать покупателю — как 009, но без снятых файлов.
create or replace function v4.files_for(p_bot_id uuid, p_product_id uuid, p_language text)
returns setof v4.product_files language sql stable as $$
  with f as (select * from v4.product_files
             where bot_id = p_bot_id and product_id = p_product_id and removed_at is null),
  pick as (
    select case
      when exists (select 1 from f where language = p_language) then 'lang'
      when exists (select 1 from f where language is null) then 'any'
      else 'all' end as mode)
  select f.* from f, pick
  where (pick.mode = 'lang' and f.language = p_language)
     or (pick.mode = 'any' and f.language is null)
     or pick.mode = 'all'
  order by f.language nulls first, f.sort, f.id
$$;

-- Кабинет — как 013, но снятый файл не показывается и не скачивается.
create or replace function v4.cabinet_files(p_bot_id uuid, p_token_sha256 text, p_now timestamptz default now())
returns table (access_id uuid, title text, kind text, ends_at timestamptz, language text,
               file_id uuid, file_name text)
language plpgsql as $$
declare
  l v4.cabinet_links;
  lang text;
begin
  update v4.cabinet_links cl set last_used_at = p_now
  where cl.token_sha256 = lower(p_token_sha256) and cl.bot_id = p_bot_id and cl.expires_at > p_now
  returning * into l;
  if not found then return; end if;
  select coalesce(b.language, 'ru') into lang from v4.buyers b where b.bot_id = p_bot_id and b.id = l.buyer_id;
  return query
  select a.id, coalesce(par.title, p.title) || coalesce(' · ' || p.variant_label, ''), a.kind, a.ends_at, lang,
         f.id, f.file_name
  from v4.access a
  join v4.products p on p.id = a.product_id
  left join v4.products par on par.id = p.parent_id
  left join lateral (
    select * from v4.files_for(p_bot_id, a.product_id, lang)
    union all
    select * from v4.files_for(p_bot_id, p.parent_id, lang)
    where p.parent_id is not null
      and not exists (select 1 from v4.product_files x
                      where x.bot_id = p_bot_id and x.product_id = a.product_id and x.removed_at is null)
  ) f on true
  where a.bot_id = p_bot_id and a.buyer_id = l.buyer_id and a.status = 'active'
    and (a.ends_at is null or a.ends_at > p_now)
  order by a.created_at desc, a.id, f.sort, f.id;
end $$;

create or replace function v4.cabinet_file(p_bot_id uuid, p_token_sha256 text, p_file_id uuid, p_now timestamptz default now())
returns table (storage_path text, file_name text)
language sql stable as $$
  select f.storage_path, f.file_name
  from v4.cabinet_links l
  join v4.product_files f on f.bot_id = l.bot_id and f.id = p_file_id and f.removed_at is null
  where l.token_sha256 = lower(p_token_sha256) and l.bot_id = p_bot_id and l.expires_at > p_now
    and exists (select 1 from v4.access a join v4.products p on p.id = a.product_id
                where a.bot_id = l.bot_id and a.buyer_id = l.buyer_id
                  and (a.product_id = f.product_id or p.parent_id = f.product_id)
                  and a.status = 'active' and (a.ends_at is null or a.ends_at > p_now))
$$;

-- Файл к товару из панели. Путь — только под префиксом своего магазина
-- (его выдаёт /api/admin/upload); до 20 действующих файлов на товар.
create or replace function v4.add_product_file(
  p_bot_id uuid, p_product_id uuid, p_language text, p_storage_path text,
  p_file_name text, p_file_bytes bigint
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  fid uuid;
begin
  if not exists (select 1 from v4.products where bot_id = p_bot_id and id = p_product_id) then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found';
  end if;
  if p_storage_path is null or left(p_storage_path, 37) <> p_bot_id::text || '/'
     or p_storage_path like '%..%'
     or btrim(coalesce(p_file_name, '')) = '' or length(p_file_name) > 200
     or (p_language is not null and p_language not in ('ru', 'kk', 'en', 'uz'))
     or (p_file_bytes is not null and p_file_bytes < 0) then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if (select count(*) from v4.product_files
      where bot_id = p_bot_id and product_id = p_product_id and removed_at is null) >= 20 then
    raise exception using errcode = 'P0001', message = 'v4:too_many';
  end if;
  insert into v4.product_files (bot_id, product_id, language, storage_path, file_name, file_bytes, sort)
  values (p_bot_id, p_product_id, p_language, p_storage_path, btrim(p_file_name), p_file_bytes,
          coalesce((select max(sort) + 1 from v4.product_files
                    where bot_id = p_bot_id and product_id = p_product_id), 0))
  returning id into fid;
  return fid;
end $$;

-- Снять файл: строка остаётся (решение 2), покупатель его больше не видит.
create or replace function v4.remove_product_file(p_bot_id uuid, p_file_id uuid)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  update v4.product_files set removed_at = now()
  where bot_id = p_bot_id and id = p_file_id and removed_at is null
  returning true
$$;

create or replace function v4.list_product_files(p_bot_id uuid, p_product_id uuid)
returns table (id uuid, language text, file_name text, file_bytes bigint)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select id, language, file_name, file_bytes from v4.product_files
  where bot_id = p_bot_id and product_id = p_product_id and removed_at is null
  order by language nulls first, sort, id
$$;

-- Фото товара: до 10 путей под префиксом своего магазина, порядок — как прислали.
create or replace function v4.set_product_photos(p_bot_id uuid, p_product_id uuid, p_paths text[])
returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  p text;
begin
  if cardinality(coalesce(p_paths, '{}')) > 10 then
    raise exception using errcode = 'P0001', message = 'v4:too_many';
  end if;
  foreach p in array coalesce(p_paths, '{}') loop
    if p is null or left(p, 37) <> p_bot_id::text || '/' or p like '%..%' then
      raise exception using errcode = 'P0001', message = 'v4:bad_status';
    end if;
  end loop;
  update v4.products set photo_paths = coalesce(p_paths, '{}')
  where bot_id = p_bot_id and id = p_product_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found';
  end if;
  return true;
end $$;

create or replace function v4.product_photo_paths(p_bot_id uuid, p_product_id uuid)
returns text[] language sql stable security invoker set search_path = v4, pg_temp as $$
  select photo_paths from v4.products where bot_id = p_bot_id and id = p_product_id
$$;

-- Курс продавца: 1 единица базовой валюты = p_units_per_base единиц валюты.
-- Базовую валюту и неизвестные коды не принимает.
create or replace function v4.set_fx_rate(p_bot_id uuid, p_currency text, p_units_per_base numeric)
returns boolean language plpgsql security invoker set search_path = v4, pg_temp as $$
begin
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:shop_not_found';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or not exists (select 1 from v4.country_currency where currency = p_currency)
     or p_currency = (select base_currency from v4.shops where bot_id = p_bot_id)
     or p_units_per_base is null or p_units_per_base <= 0 or p_units_per_base >= 1000000000 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  insert into v4.fx_rates (bot_id, currency, units_per_base, updated_at)
  values (p_bot_id, p_currency, p_units_per_base, now())
  on conflict (bot_id, currency) do update
    set units_per_base = excluded.units_per_base, updated_at = excluded.updated_at;
  return true;
end $$;

create or replace function v4.list_fx_rates(p_bot_id uuid)
returns table (currency text, units_per_base numeric, updated_at timestamptz)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select currency, units_per_base, updated_at from v4.fx_rates
  where bot_id = p_bot_id order by currency
$$;

revoke all on function
  v4.add_product_file(uuid, uuid, text, text, text, bigint),
  v4.remove_product_file(uuid, uuid),
  v4.list_product_files(uuid, uuid),
  v4.set_product_photos(uuid, uuid, text[]),
  v4.product_photo_paths(uuid, uuid),
  v4.set_fx_rate(uuid, text, numeric),
  v4.list_fx_rates(uuid)
  from public, anon, authenticated;
grant execute on function
  v4.add_product_file(uuid, uuid, text, text, text, bigint),
  v4.remove_product_file(uuid, uuid),
  v4.list_product_files(uuid, uuid),
  v4.set_product_photos(uuid, uuid, text[]),
  v4.product_photo_paths(uuid, uuid),
  v4.set_fx_rate(uuid, text, numeric),
  v4.list_fx_rates(uuid)
  to service_role, tenant_bot;

-- Проверка (должна вернуть 7 и true):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('add_product_file', 'remove_product_file',
--    'list_product_files', 'set_product_photos', 'product_photo_paths', 'set_fx_rate', 'list_fx_rates');
-- select exists (select 1 from information_schema.columns
--  where table_schema = 'v4' and table_name = 'product_files' and column_name = 'removed_at');
