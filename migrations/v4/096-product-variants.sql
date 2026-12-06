-- Варианты товара из панели и в чате (разбор 06.12, 22.16). Схема вариантов
-- была с 004 (products.parent_id + variant_label), но завести вариант («размер
-- M», «красный») продавец не мог ни из панели, ни у помощника, а в чате товар с
-- вариантами молча возвращал покупателя в каталог (create_offer: choose_variant).
--   save_variant  — новый вариант или правка подписи и цены. Вид, «вещь» и учёт
--                   остатка — как у товара: вариант продаётся тем же путём;
--   list_variants — варианты товара для панели и для карточки в чате;
--   set_variant_active — снять вариант с продажи и вернуть (status + archived_at).
-- Удаления нет (решение 2): в заказах вариант должен остаться.

create or replace function v4.save_variant(
  p_bot_id uuid, p_parent_id uuid, p_label text, p_price_minor bigint,
  p_variant_id uuid default null
) returns uuid language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  par v4.products;
  v_label text := btrim(coalesce(p_label, ''));
  vid uuid;
begin
  select * into par from v4.products where bot_id = p_bot_id and id = p_parent_id;
  if not found or par.parent_id is not null then
    raise exception using errcode = 'P0001', message = 'v4:product_not_found';
  end if;
  if v_label = '' or length(v_label) > 60 or p_price_minor is null or p_price_minor < 0
     or p_price_minor > 100000000000 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  if p_variant_id is null then
    insert into v4.products (bot_id, title, kind, base_price_minor, description, track_stock,
                             physical, term, parent_id, variant_label)
    values (p_bot_id, par.title, par.kind, p_price_minor, par.description, par.track_stock,
            par.physical, par.term, par.id, v_label)
    returning id into vid;
    return vid;
  end if;
  update v4.products set variant_label = v_label, base_price_minor = p_price_minor,
    title = par.title
  where bot_id = p_bot_id and id = p_variant_id and parent_id = par.id
  returning id into vid;
  if vid is null then raise exception using errcode = 'P0001', message = 'v4:product_not_found'; end if;
  return vid;
end $$;

create or replace function v4.list_variants(p_bot_id uuid, p_parent_id uuid)
returns table (id uuid, label text, base_price_minor bigint, status text, on_hand integer)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select v.id, v.variant_label, v.base_price_minor, v.status, v4.stock_on_hand(v.bot_id, v.id)
  from v4.products v
  where v.bot_id = p_bot_id and v.parent_id = p_parent_id
  order by v.created_at, v.id
$$;

create or replace function v4.set_variant_active(p_bot_id uuid, p_variant_id uuid, p_active boolean)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with u as (
    update v4.products
    set status = case when p_active then 'active' else 'archived' end,
        archived_at = case when p_active then null else coalesce(archived_at, now()) end
    where bot_id = p_bot_id and id = p_variant_id and parent_id is not null
    returning 1)
  select exists (select 1 from u)
$$;

revoke all on function
  v4.save_variant(uuid, uuid, text, bigint, uuid),
  v4.list_variants(uuid, uuid),
  v4.set_variant_active(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function
  v4.save_variant(uuid, uuid, text, bigint, uuid),
  v4.list_variants(uuid, uuid),
  v4.set_variant_active(uuid, uuid, boolean)
  to service_role, tenant_bot;

select v4.bump_schema(96);

-- Проверка (должно вернуть 96 и 3):
-- select v4.schema_version();
-- select count(*) from pg_proc where proname in ('save_variant', 'list_variants', 'set_variant_active') and pronamespace = 'v4'::regnamespace;
