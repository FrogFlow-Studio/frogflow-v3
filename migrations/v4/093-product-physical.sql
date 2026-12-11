-- Физический товар из панели (разбор 06.12, 22.16 и 3.5). До 093 признак «вещь»
-- (products.physical, 035) ставил только склад (триггер «учёт остатка ⇒ physical»)
-- и перенос; из панели и у помощника задать его было нельзя: торт без учёта
-- остатка становился цифровым (без доставки). Теперь save_product принимает
-- p_physical: true/false — так и записать, null — при создании false, при правке
-- не трогать. Склад по-прежнему делает товар физическим (триггер 035).
-- list_products отдаёт physical, чтобы панель показала галочку.

drop function if exists v4.save_product(uuid, text, text, bigint, text, uuid, boolean);
create or replace function v4.save_product(
  p_bot_id uuid, p_title text, p_kind text, p_price_minor bigint,
  p_description text default null, p_product_id uuid default null,
  p_track_stock boolean default false, p_physical boolean default null
) returns uuid language plpgsql as $$
declare
  pid uuid;
begin
  if p_kind not in ('file', 'club') or coalesce(p_title, '') = '' or p_price_minor is null or p_price_minor < 0 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if p_product_id is null then
    insert into v4.products (bot_id, title, kind, base_price_minor, description, track_stock, physical)
    values (p_bot_id, p_title, p_kind, p_price_minor, p_description, p_track_stock,
            coalesce(p_physical, false))
    returning id into pid;
    return pid;
  end if;
  update v4.products set title = p_title, description = p_description,
    base_price_minor = p_price_minor, track_stock = p_track_stock,
    physical = coalesce(p_physical, physical)
   where id = p_product_id and bot_id = p_bot_id
   returning id into pid;
  if pid is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  return pid;
end $$;

drop function if exists v4.list_products(uuid);
create or replace function v4.list_products(p_bot_id uuid)
returns table (
  id uuid, title text, kind text, status text, base_price_minor bigint,
  description text, track_stock boolean, on_hand integer, physical boolean
) language sql stable as $$
  select p.id, p.title, p.kind, p.status, p.base_price_minor, p.description, p.track_stock,
    v4.stock_on_hand(p.bot_id, p.id), p.physical
  from v4.products p
  where p.bot_id = p_bot_id and p.parent_id is null
  order by p.created_at, p.id
$$;

revoke all on function
  v4.save_product(uuid, text, text, bigint, text, uuid, boolean, boolean),
  v4.list_products(uuid)
  from public, anon, authenticated;
grant execute on function
  v4.save_product(uuid, text, text, bigint, text, uuid, boolean, boolean),
  v4.list_products(uuid)
  to service_role, tenant_bot;

select v4.bump_schema(93);

-- Проверка (должно вернуть 93 и 8):
-- select v4.schema_version();
-- select pronargs from pg_proc where proname = 'save_product' and pronamespace = 'v4'::regnamespace;
