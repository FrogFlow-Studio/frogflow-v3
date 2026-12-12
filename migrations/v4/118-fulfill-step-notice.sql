-- v4/118: покупатель узнаёт о шаге выдачи (разбор 35.3).
--
-- Продавец двигает заказ «Принят → В работе → Готов → Передан» (панель «Сегодня»,
-- помощник), а покупателю раньше не приходило ничего: карточка шага была, но её
-- никто не отправлял. Теперь каждый шаг ставит покупателю уведомление в очередь
-- (v4.notify, вид fulfill_step) с номером заказа и шагом; очередь шлёт карточку с
-- кнопкой «Заказ». Ключ уведомления — заказ и шаг: повтор шага, двойной клик или
-- два крона второго сообщения не дают. Схема только v4.

create or replace function v4.advance_fulfillment(
  p_bot_id uuid, p_order_id uuid, p_step text, p_created_by text
) returns text language plpgsql as $$
declare
  last_step text;
  expect text;
  o record;
begin
  select id, no, buyer_id into o from v4.orders
   where id = p_order_id and bot_id = p_bot_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  select step into last_step from v4.fulfillment_steps
   where order_id = p_order_id order by id desc limit 1;
  expect := case last_step
    when 'accepted' then 'working'
    when 'working' then 'ready'
    when 'ready' then 'handed'
    else 'accepted' end;
  if last_step = 'handed' or p_step is distinct from expect then
    raise exception using errcode = 'P0001', message = 'v4:bad_step';
  end if;
  insert into v4.fulfillment_steps (bot_id, order_id, step, created_by)
  values (p_bot_id, p_order_id, p_step, p_created_by);
  if p_step = 'accepted' then
    perform v4.open_case(p_bot_id, 'fulfillment', 'order:' || p_order_id::text, p_created_by,
      null, p_order_id, jsonb_build_object('step', p_step));
  end if;
  if o.buyer_id is not null then
    perform v4.notify(p_bot_id, 'buyer', 'now', 'fulfill_step',
      'fulfill_step:' || p_order_id::text || ':' || p_step, null, p_order_id,
      jsonb_build_object('buyer_id', o.buyer_id, 'order_no', o.no, 'step', p_step));
  end if;
  return p_step;
end $$;

select v4.bump_schema(118);

-- Проверка (должно вернуть 118 и true):
-- select v4.schema_version();
-- select pg_get_functiondef('v4.advance_fulfillment(uuid,uuid,text,text)'::regprocedure)
--   like '%fulfill_step%';
