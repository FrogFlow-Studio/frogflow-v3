-- v4/136: счёт на оплату и акт для юрлиц (этап 10.5 плана 12.12).
--
-- Покупатель-организация просит счёт и потом акт. Продавец вписывает реквизиты
-- покупателя на заказе (v4.order_buyer_legal: одна строка на заказ, правка с
-- условием на rev), панель собирает PDF на 4 языках. Реквизиты продавца —
-- его текст «Реквизиты» из юридических настроек (legal_requisites), как на
-- витрине. Номер счёта и акта — номер заказа. Строки документа — позиции
-- заказа одной суммой по названию и цене, доставка отдельной строкой, скидки
-- одной строкой так, чтобы итог совпал с суммой заказа. Акт — только по
-- полностью оплаченному и не отменённому заказу. Денежные таблицы не меняются.

create table if not exists v4.order_buyer_legal (
  bot_id uuid not null,
  order_id uuid not null,
  company text not null check (length(btrim(company)) between 1 and 300),
  tax_id text not null default '' check (length(tax_id) <= 32),
  address text not null default '' check (length(address) <= 500),
  rev integer not null default 1,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (bot_id, order_id),
  foreign key (bot_id, order_id) references v4.orders (bot_id, id)
);
alter table v4.order_buyer_legal enable row level security;
drop policy if exists tenant_isolation on v4.order_buyer_legal;
create policy tenant_isolation on v4.order_buyer_legal for all to tenant_bot
  using (bot_id = v4.current_bot_id()) with check (bot_id = v4.current_bot_id());
revoke all on v4.order_buyer_legal from public, anon, authenticated, tenant_bot;
grant select, insert, update on v4.order_buyer_legal to service_role, tenant_bot;

-- Записать реквизиты покупателя: p_rev null — первая запись (уже есть — null),
-- иначе правка только той версии, что видел продавец. Возвращает новую rev или null.
create or replace function v4.save_order_buyer_legal(
  p_bot_id uuid, p_order_id uuid, p_company text, p_tax_id text, p_address text,
  p_rev integer, p_by text
) returns integer language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  r integer;
begin
  if not exists (select 1 from v4.orders where bot_id = p_bot_id and id = p_order_id) then
    raise exception using errcode = 'P0001', message = 'v4:order_not_found';
  end if;
  if length(btrim(coalesce(p_company, ''))) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:legal_empty';
  end if;
  if p_rev is null then
    insert into v4.order_buyer_legal (bot_id, order_id, company, tax_id, address, updated_by)
    values (p_bot_id, p_order_id, btrim(p_company), btrim(coalesce(p_tax_id, '')),
            btrim(coalesce(p_address, '')), p_by)
    on conflict (bot_id, order_id) do nothing
    returning rev into r;
  else
    update v4.order_buyer_legal
       set company = btrim(p_company), tax_id = btrim(coalesce(p_tax_id, '')),
           address = btrim(coalesce(p_address, '')), rev = rev + 1,
           updated_by = p_by, updated_at = now()
     where bot_id = p_bot_id and order_id = p_order_id and rev = p_rev
    returning rev into r;
  end if;
  return r;
end $$;

-- Данные документа: заказ, деньги, строки, реквизиты покупателя. null — заказа нет.
create or replace function v4.order_document(p_bot_id uuid, p_order_id uuid)
returns jsonb language sql stable security invoker set search_path = v4, pg_temp as $$
  select jsonb_build_object(
    'no', o.no,
    'created_at', o.created_at,
    'status', o.status,
    'currency', o.currency,
    'total_minor', o.total_minor,
    'delivery_minor', o.delivery_minor,
    'paid_minor', m.paid_minor,
    'money_state', m.money_state,
    'buyer_name', b.name,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('title', x.title, 'price_minor', x.price_minor, 'qty', x.qty)
                       order by x.first_id)
        from (select i.title, i.price_minor, count(*) as qty, min(i.id) as first_id
                from v4.order_items i
               where i.bot_id = o.bot_id and i.order_id = o.id
               group by i.title, i.price_minor) x), '[]'::jsonb),
    'legal', (select jsonb_build_object('company', l.company, 'tax_id', l.tax_id,
                                        'address', l.address, 'rev', l.rev)
                from v4.order_buyer_legal l
               where l.bot_id = o.bot_id and l.order_id = o.id))
  from v4.orders o
  join v4.order_money m on m.order_id = o.id
  left join v4.buyers b on b.bot_id = o.bot_id and b.id = o.buyer_id
  where o.bot_id = p_bot_id and o.id = p_order_id
$$;

revoke all on function
  v4.save_order_buyer_legal(uuid, uuid, text, text, text, integer, text),
  v4.order_document(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  v4.save_order_buyer_legal(uuid, uuid, text, text, text, integer, text),
  v4.order_document(uuid, uuid)
  to service_role, tenant_bot;

select v4.bump_schema(136);

-- Проверка (должно вернуть 136 и 1):
-- select v4.schema_version();
-- select count(*) from information_schema.tables where table_schema = 'v4' and table_name = 'order_buyer_legal';
