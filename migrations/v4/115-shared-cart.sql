-- v4/115: одна корзина покупателя на чат и Mini App (разбор 06.12: 10.7, 19.1, 9.6;
-- решение Якова 12.12). Только схема v4, public не трогается. На боевую базу
-- ставит отдельное «да».
--
-- До 115 корзина Mini App жила в браузере (localStorage), а чат знал только
-- предложения: второе устройство, Mini App и чат видели разное, и сайт с чатом
-- могли собрать покупателю два разных заказа.
-- Теперь у покупателя магазина одна строка v4.carts. Mini App пишет её целиком
-- условной записью по rev (два окна не затирают друг друга молча), чат читает
-- её и делает из неё предложение («Корзина» в каталоге). Заказ из корзины —
-- Mini App или предложение, сделанное из корзины, — корзину очищает.
-- Строки — до 10, каждая: товар (или вариант), количество и снимок названия и
-- цены для показа. Цена заказа берётся из базы, не из снимка.

create table v4.carts (
  bot_id uuid not null references v4.shops (bot_id) on delete cascade,
  buyer_id uuid not null,
  lines jsonb not null default '[]'::jsonb
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 10),
  rev integer not null default 0 check (rev >= 0),
  -- Предложение, которое чат сделал из корзины: его оплата очищает корзину.
  offer_id text,
  updated_at timestamptz not null default now(),
  primary key (bot_id, buyer_id),
  foreign key (bot_id, buyer_id) references v4.buyers (bot_id, id) on delete cascade
);

-- Корзина и её версия. Нет строки — пустая корзина версии 0.
create or replace function v4.cart_of(p_bot_id uuid, p_buyer_id uuid)
returns table (lines jsonb, rev integer, offer_id text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select coalesce(c.lines, '[]'::jsonb), coalesce(c.rev, 0), c.offer_id
    from (select 1) one
    left join v4.carts c on c.bot_id = p_bot_id and c.buyer_id = p_buyer_id
$$;

-- Записать корзину, если её версия всё ещё p_rev. Итог — новая версия или null
-- (корзину успели поменять: перечитать и слить). Новая запись снимает offer_id:
-- корзина уже не та, из которой сделано предложение.
create or replace function v4.cart_save(p_bot_id uuid, p_buyer_id uuid, p_lines jsonb, p_rev integer)
returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  n integer;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 10 then
    raise exception using errcode = 'P0001', message = 'v4:bad_cart';
  end if;
  if p_rev = 0 then
    insert into v4.carts (bot_id, buyer_id, lines, rev)
    values (p_bot_id, p_buyer_id, p_lines, 1)
    on conflict (bot_id, buyer_id) do update
      set lines = excluded.lines, rev = 1, offer_id = null, updated_at = now()
      where v4.carts.rev = 0
    returning rev into n;
    return n;
  end if;
  update v4.carts set lines = p_lines, rev = rev + 1, offer_id = null, updated_at = now()
   where bot_id = p_bot_id and buyer_id = p_buyer_id and rev = p_rev
  returning rev into n;
  return n;
end $$;

-- Чат сделал из корзины версии p_rev предложение. Корзина не та — false.
create or replace function v4.cart_offered(p_bot_id uuid, p_buyer_id uuid, p_rev integer, p_offer_id text)
returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with u as (
    update v4.carts set offer_id = upper(p_offer_id), updated_at = now()
     where bot_id = p_bot_id and buyer_id = p_buyer_id and rev = p_rev
    returning 1)
  select exists (select 1 from u)
$$;

-- Заказ оформлен: очистить корзину. p_offer_id — только если предложение сделано
-- из неё (заказ по другому предложению корзину не трогает); p_rev — только если
-- корзина та же, из которой собран заказ Mini App (её не поменяли в другом окне).
create or replace function v4.cart_clear(
  p_bot_id uuid, p_buyer_id uuid, p_offer_id text default null, p_rev integer default null
) returns boolean language sql security invoker set search_path = v4, pg_temp as $$
  with u as (
    update v4.carts set lines = '[]'::jsonb, rev = rev + 1, offer_id = null, updated_at = now()
     where bot_id = p_bot_id and buyer_id = p_buyer_id and jsonb_array_length(lines) > 0
       and (p_offer_id is null or offer_id = upper(p_offer_id))
       and (p_rev is null or rev = p_rev)
    returning 1)
  select exists (select 1 from u)
$$;

alter table v4.carts enable row level security;
create policy tenant_isolation on v4.carts for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.carts from public, anon, authenticated, tenant_bot;
grant select, insert, update, delete on v4.carts to service_role;
grant select, insert, update on v4.carts to tenant_bot;

revoke all on function v4.cart_of(uuid, uuid), v4.cart_save(uuid, uuid, jsonb, integer),
  v4.cart_offered(uuid, uuid, integer, text), v4.cart_clear(uuid, uuid, text, integer)
  from public, anon, authenticated;
grant execute on function v4.cart_of(uuid, uuid), v4.cart_save(uuid, uuid, jsonb, integer),
  v4.cart_offered(uuid, uuid, integer, text), v4.cart_clear(uuid, uuid, text, integer)
  to service_role, tenant_bot;

select v4.bump_schema(115);

-- Проверка (должно вернуть 115, 1 и 4):
-- select v4.schema_version();
-- select count(*) from pg_tables where schemaname = 'v4' and tablename = 'carts';
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname in ('cart_of', 'cart_save', 'cart_offered', 'cart_clear');
