-- «Как в прошлый раз» (экзамен 02.12, 19 золотых диалогов v3): товары последнего
-- оплаченного заказа покупателя. Оплачен — выдан (fulfilled) или книга покрыла сумму;
-- неоплаченный, отменённый, просроченный и тестовый заказ повтором не служит.
-- Только действующие товары, по порядку строк заказа. Пусто — повторять нечего.
create or replace function v4.last_paid_products(p_bot_id uuid, p_buyer_id uuid)
returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  with last as (
    select o.id from v4.orders o
    where o.bot_id = p_bot_id and o.buyer_id = p_buyer_id and not o.is_test
      and (o.status = 'fulfilled'
           or (o.status = 'open' and o.total_minor > 0
               and v4.order_paid_minor(o.id, o.currency) >= o.total_minor))
    order by o.created_at desc, o.id desc
    limit 1
  ), items as (
    select i.product_id, min(i.id) first_line
    from v4.order_items i
    join last on last.id = i.order_id
    join v4.products p on p.bot_id = p_bot_id and p.id = i.product_id and p.status = 'active'
    where i.bot_id = p_bot_id
    group by i.product_id
  )
  select coalesce(jsonb_agg(product_id order by first_line), '[]'::jsonb) from items
$$;

revoke all on function v4.last_paid_products(uuid, uuid) from public, anon, authenticated;
grant execute on function v4.last_paid_products(uuid, uuid) to service_role, tenant_bot;

-- Метка «#кпп» (AATeach 07.10, 10 золотых диалогов v3): действующие товары, у которых
-- в ключевых словах есть это слово целиком. Ключевое слово может быть фразой
-- («пазлы кпп») или с решёткой («#кпп»); регистр не важен. По порядку названия и id.
create or replace function v4.products_by_tag(p_bot_id uuid, p_tag text)
returns jsonb
language sql stable security invoker set search_path = v4, pg_temp as $$
  with t as (select lower(btrim(ltrim(btrim(coalesce(p_tag, '')), '#'))) tag),
  hits as (
    select p.id, p.title from v4.products p, t
    where p.bot_id = p_bot_id and p.status = 'active' and t.tag <> ''
      and exists (
        select 1 from unnest(p.keywords) k,
          regexp_split_to_table(lower(k), '[\s,;]+') w
        where ltrim(w, '#') = t.tag)
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title) order by title, id),
                  '[]'::jsonb)
  from hits
$$;

revoke all on function v4.products_by_tag(uuid, text) from public, anon, authenticated;
grant execute on function v4.products_by_tag(uuid, text) to service_role, tenant_bot;

-- Проверка (должно вернуть две строки):
--   select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and proname in ('last_paid_products', 'products_by_tag');
