-- v4/149: «Отписаться» от рекламных сообщений (вопрос 14, 13.12; перенос v3
-- core/customers/opt-out).
--
-- В v4 покупатель не мог отказаться от акций и напоминаний иначе, чем заблокировав
-- бота — тогда до него не доходили и сообщения о заказе. Теперь:
--  * v4.buyers.marketing_off_at — когда покупатель отписался (null — подписан);
--  * set_marketing_off — кнопка «Отписаться», слова «стоп»/«подписаться»; условная
--    запись: true — флаг изменён этим вызовом;
--  * notify не ставит покупателю рекламные виды (marketing_kind), если он отписан
--    (строка со статусом skipped):
--    возвратная продажа, день рождения, похожие, акция и напоминание о ней,
--    брошенная корзина, просьба оценить. О заказе, оплате и выдаче — приходят;
--  * рассылка воронкой (broadcast_audience) отписанных пропускает;
--  * carry_marketing_off — перенос bot_users.opt_out из v3.
-- Схема только v4.

alter table v4.buyers add column if not exists marketing_off_at timestamptz;

-- Пропущенное из-за отписки — строка 'skipped': отправщик её не берёт, а крон,
-- который ищет «кому ещё не писали», не выбирает отписанного снова и снова.
alter table v4.notifications drop constraint if exists notifications_status_check;
alter table v4.notifications add constraint notifications_status_check
  check (status in ('queued', 'sending', 'sent', 'failed', 'unknown', 'skipped'));

create or replace function v4.marketing_kind(p_kind text) returns boolean
language sql immutable set search_path = v4, pg_temp as $$
  select p_kind in ('winback', 'birthday', 'similar', 'offer_announce', 'offer_remind',
                    'cart_nudge', 'review_ask')
$$;

create or replace function v4.notify(
  p_bot_id uuid, p_audience text, p_urgency text, p_kind text, p_dedupe_key text,
  p_case_id uuid default null, p_order_id uuid default null, p_params jsonb default '{}'::jsonb
) returns boolean language plpgsql as $$
declare
  nid bigint;
  who uuid;
begin
  -- 149: отписанному покупателю рекламу не ставим.
  if p_audience = 'buyer' and v4.marketing_kind(p_kind) then
    who := case when coalesce(p_params ->> 'buyer_id', '') ~ '^[0-9a-f-]{36}$'
                then (p_params ->> 'buyer_id')::uuid end;
    if who is null and p_order_id is not null then
      select buyer_id into who from v4.orders where id = p_order_id and bot_id = p_bot_id;
    end if;
    if who is not null and exists (select 1 from v4.buyers b
                                    where b.bot_id = p_bot_id and b.id = who
                                      and b.marketing_off_at is not null) then
      insert into v4.notifications (bot_id, audience, urgency, kind, dedupe_key, case_id, order_id,
                                    params, status, error)
      values (p_bot_id, p_audience, p_urgency, p_kind, p_dedupe_key, p_case_id, p_order_id,
              p_params, 'skipped', 'marketing_off')
      on conflict (bot_id, dedupe_key) do nothing;
      return false;
    end if;
  end if;
  insert into v4.notifications (bot_id, audience, urgency, kind, dedupe_key, case_id, order_id, params)
  values (p_bot_id, p_audience, p_urgency, p_kind, p_dedupe_key, p_case_id, p_order_id, p_params)
  on conflict (bot_id, dedupe_key) do nothing
  returning id into nid;
  return nid is not null;
end $$;

-- security definer: у tenant_bot нет update на v4.buyers.
create or replace function v4.set_marketing_off(p_bot_id uuid, p_buyer_id uuid, p_off boolean)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  if p_off then
    update v4.buyers set marketing_off_at = now()
     where bot_id = p_bot_id and id = p_buyer_id and marketing_off_at is null;
  else
    update v4.buyers set marketing_off_at = null
     where bot_id = p_bot_id and id = p_buyer_id and marketing_off_at is not null;
  end if;
  return found;
end $$;

create or replace function v4.carry_marketing_off(p_bot_id uuid, p_channel text, p_external_id text)
returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  b uuid;
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select buyer_id into b from v4.buyer_channels
    where bot_id = p_bot_id and channel = p_channel and external_id = p_external_id;
  if b is null then return false; end if;
  update v4.buyers set marketing_off_at = coalesce(marketing_off_at, now())
   where bot_id = p_bot_id and id = b;
  return true;
end $$;

-- Рассылка воронкой: отписанные не получают.
create or replace function v4.broadcast_audience(p_bot_id uuid, p_after text, p_limit integer)
returns table (external_id text, language text)
language sql stable security invoker set search_path = v4, pg_temp as $$
  select c.external_id, coalesce(b.language, 'ru')
  from v4.buyer_channels c
  join v4.buyers b on b.bot_id = c.bot_id and b.id = c.buyer_id
  where c.bot_id = p_bot_id and c.channel = 'telegram'
    and c.external_id > coalesce(p_after, '')
    and b.marketing_off_at is null
  order by c.external_id
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

revoke all on function v4.set_marketing_off(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function v4.carry_marketing_off(uuid, text, text) from public, anon, authenticated;
grant execute on function v4.set_marketing_off(uuid, uuid, boolean) to service_role, tenant_bot;
grant execute on function v4.carry_marketing_off(uuid, text, text) to service_role, tenant_bot;
grant execute on function v4.marketing_kind(text) to service_role, tenant_bot;

select v4.bump_schema(149);

-- Проверка (должно вернуть 149 и 3):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'v4' and p.proname in ('marketing_kind', 'set_marketing_off', 'carry_marketing_off');
