-- Откат v4/079: функции панели убраны, выдача и кабинет — как 009 и 013.
drop function if exists v4.list_fx_rates(uuid);
drop function if exists v4.set_fx_rate(uuid, text, numeric);
drop function if exists v4.product_photo_paths(uuid, uuid);
drop function if exists v4.set_product_photos(uuid, uuid, text[]);
drop function if exists v4.list_product_files(uuid, uuid);
drop function if exists v4.remove_product_file(uuid, uuid);
drop function if exists v4.add_product_file(uuid, uuid, text, text, text, bigint);
alter table v4.product_files drop column if exists removed_at;

create or replace function v4.files_for(p_bot_id uuid, p_product_id uuid, p_language text)
returns setof v4.product_files language sql stable as $$
  with f as (select * from v4.product_files where bot_id = p_bot_id and product_id = p_product_id),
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
  -- Файлы варианта; если у варианта своих нет — файлы основного товара.
  left join lateral (
    select * from v4.files_for(p_bot_id, a.product_id, lang)
    union all
    select * from v4.files_for(p_bot_id, p.parent_id, lang)
    where p.parent_id is not null
      and not exists (select 1 from v4.product_files x where x.bot_id = p_bot_id and x.product_id = a.product_id)
  ) f on true
  where a.bot_id = p_bot_id and a.buyer_id = l.buyer_id and a.status = 'active'
    and (a.ends_at is null or a.ends_at > p_now)
  order by a.created_at desc, a.id, f.sort, f.id;
end $$;

-- Путь файла для скачивания — только если ссылка жива и у покупателя есть
-- действующий доступ к товару этого файла (или к его варианту). Иначе пусто.
create or replace function v4.cabinet_file(p_bot_id uuid, p_token_sha256 text, p_file_id uuid, p_now timestamptz default now())
returns table (storage_path text, file_name text)
language sql stable as $$
  select f.storage_path, f.file_name
  from v4.cabinet_links l
  join v4.product_files f on f.bot_id = l.bot_id and f.id = p_file_id
  where l.token_sha256 = lower(p_token_sha256) and l.bot_id = p_bot_id and l.expires_at > p_now
    and exists (select 1 from v4.access a join v4.products p on p.id = a.product_id
                where a.bot_id = l.bot_id and a.buyer_id = l.buyer_id
                  and (a.product_id = f.product_id or p.parent_id = f.product_id)
                  and a.status = 'active' and (a.ends_at is null or a.ends_at > p_now))
$$;
