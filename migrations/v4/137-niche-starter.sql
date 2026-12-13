-- 137: примеры ниши для пустого магазина v4 (этап 10.7).
-- В v4 нет скрытого товара и категорий: примеры кладутся архивными
-- (покупатель видит только status = 'active'), продавец правит пример и
-- нажимает «Показать покупателям» (publish_product). Набор кладётся одним
-- вызовом и только в магазин без единого товара: строка магазина
-- блокируется, из двух одновременных вызовов второй получает not_empty.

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

-- «Показать покупателям»: архивный товар (пример или снятый) снова в продаже.
-- false — товар уже в продаже или не найден.
create or replace function v4.publish_product(p_bot_id uuid, p_product_id uuid)
returns boolean language plpgsql as $$
begin
  update v4.products set status = 'active', archived_at = null
   where bot_id = p_bot_id and id = p_product_id and status = 'archived' and parent_id is null;
  return found;
end $$;

revoke all on function v4.add_starter(uuid, jsonb), v4.publish_product(uuid, uuid)
  from public, anon, authenticated;
grant execute on function v4.add_starter(uuid, jsonb), v4.publish_product(uuid, uuid)
  to service_role, tenant_bot;

select v4.bump_schema(137);

-- Проверка (должно вернуть 137 и 2):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in ('add_starter', 'publish_product');
