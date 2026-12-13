-- Откат 158: набор примеров снова без уроков и потока (как в 137). Созданные
-- примеры с уроками остаются архивными товарами.
create or replace function v4.add_starter(p_bot_id uuid, p_items jsonb)
returns integer language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  it jsonb;
  n integer := 0;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 20 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  perform 1 from v4.shops where bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:shop_not_found'; end if;
  if exists (select 1 from v4.products where bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:catalog_not_empty';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    if coalesce(it->>'title', '') = '' or (it->>'price_minor') is null
       or (it->>'price_minor')::bigint < 0 then
      raise exception using errcode = 'P0001', message = 'v4:bad_status';
    end if;
    insert into v4.products (bot_id, title, kind, base_price_minor, description, physical,
                             status, archived_at)
    values (p_bot_id, it->>'title', 'file', (it->>'price_minor')::bigint, it->>'description',
            coalesce((it->>'physical')::boolean, false), 'archived', now());
    n := n + 1;
  end loop;
  return n;
end $$;

update v4.schema_version set version = 157, updated_at = now() where id and version = 158;
