-- Допродажа в карточке (план, неделя 7, идея 13): продавец вручную связывает товар
-- с 1–3 другими («к папке берут маркеры»). На карточке товара покупатель видит
-- строку «С этим берут: …» и кнопки этих товаров (в Direct — сколько влезет из 3).
-- Связи — только между живыми товарами своего магазина (не вариантами), не сам с
-- собой; сохранение заменяет весь список товара целиком. Архивный товар в выдаче
-- не показывается. Схема только v4.

create table if not exists v4.product_links (
  bot_id uuid not null,
  product_id uuid not null,
  related_id uuid not null,
  position smallint not null check (position between 1 and 3),
  created_by text not null,
  created_at timestamptz not null default now(),
  primary key (product_id, related_id),
  unique (product_id, position),
  check (product_id <> related_id),
  foreign key (bot_id, product_id) references v4.products (bot_id, id) on delete cascade,
  foreign key (bot_id, related_id) references v4.products (bot_id, id) on delete cascade
);

alter table v4.product_links enable row level security;
drop policy if exists tenant_isolation on v4.product_links;
create policy tenant_isolation on v4.product_links for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.product_links from public, anon, authenticated, tenant_bot;
grant select, insert, delete on v4.product_links to service_role, tenant_bot;

-- Связанные товары для карточки: только живые, по порядку.
create or replace function v4.product_links_of(p_bot_id uuid, p_product_id uuid)
returns table (id uuid, title text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select p.id, p.title from v4.product_links l
  join v4.products p on p.bot_id = l.bot_id and p.id = l.related_id
  where l.bot_id = p_bot_id and l.product_id = p_product_id and p.status = 'active'
  order by l.position
$$;

-- Заменить список связей товара. Итог: ok, no_product (товара нет или он не живой),
-- bad_related (свой же, чужой, вариант, архив, повтор), too_many (больше 3).
create or replace function v4.set_product_links(
  p_bot_id uuid, p_product_id uuid, p_related uuid[], p_by text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  ids uuid[] := coalesce(p_related, '{}');
begin
  if coalesce(length(btrim(p_by)), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  if cardinality(ids) > 3 then return 'too_many'; end if;
  perform 1 from v4.products p
   where p.bot_id = p_bot_id and p.id = p_product_id and p.status = 'active' and p.parent_id is null
   for update;
  if not found then return 'no_product'; end if;
  if (select count(distinct x) from unnest(ids) x) <> cardinality(ids)
     or p_product_id = any(ids)
     or (select count(*) from v4.products p
          where p.bot_id = p_bot_id and p.id = any(ids)
            and p.status = 'active' and p.parent_id is null) <> cardinality(ids) then
    return 'bad_related';
  end if;
  delete from v4.product_links where bot_id = p_bot_id and product_id = p_product_id;
  insert into v4.product_links (bot_id, product_id, related_id, position, created_by)
  select p_bot_id, p_product_id, u.id, u.i, btrim(p_by)
  from unnest(ids) with ordinality u(id, i);
  return 'ok';
end $$;

revoke all on function v4.product_links_of(uuid, uuid),
  v4.set_product_links(uuid, uuid, uuid[], text) from public, anon, authenticated;
grant execute on function v4.product_links_of(uuid, uuid),
  v4.set_product_links(uuid, uuid, uuid[], text) to service_role, tenant_bot;

-- Проверка (должна вернуть 1 и 2):
-- select (select count(*) from information_schema.tables
--          where table_schema = 'v4' and table_name = 'product_links') as t,
--        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--          where n.nspname = 'v4' and p.proname in ('product_links_of', 'set_product_links')) as fns;
