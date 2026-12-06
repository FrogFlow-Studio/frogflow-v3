-- Обезличивание и мёртвое (разбор 06.12, этап 5: 20.11, 22.11).
-- 1. forget_buyer (023) не трогал адрес доставки из заказа (fulfill_address, 029):
--    после «удалить мои данные» адрес оставался. Теперь он стирается, а при
--    открытом заказе обезличить нельзя (v4:buyer_has_open_orders) — адрес нужен
--    для выдачи. Панель показывает кнопку «Удалить данные покупателя».
-- 2. enqueue_broadcast (024) ставил задачу 'broadcast', которую не берёт ни один
--    исполнитель: задачи копились бы без отправки. Рассылки v4 идут воронкой
--    (запуск broadcast в v4-funnels). Функция удалена, строк она не создавала.

create or replace function v4.forget_buyer(
  p_bot_id uuid, p_buyer_id uuid, p_by text, p_now timestamptz default now()
) returns boolean language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  -- Ключи jsonb, где лежат слова покупателя (пересказ передачи, причина, текст).
  pii text[] := array['reason', 'summary', 'text', 'comment', 'note', 'name', 'phone', 'email', 'question'];
begin
  if v4.current_bot_id() is not null and v4.current_bot_id() <> p_bot_id then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  -- Адрес открытого заказа нужен для выдачи: сначала закрыть заказ, потом обезличить.
  if exists (select 1 from v4.orders
             where bot_id = p_bot_id and buyer_id = p_buyer_id and status = 'open') then
    raise exception using errcode = 'P0001', message = 'v4:buyer_has_open_orders';
  end if;
  update v4.buyers set name = null, email = null, forgotten_at = coalesce(forgotten_at, p_now)
  where bot_id = p_bot_id and id = p_buyer_id;
  if not found then return false; end if;
  -- Адрес доставки (029) лежит в заказе; суммы, номера и статусы остаются.
  update v4.orders set fulfill_address = null
  where bot_id = p_bot_id and buyer_id = p_buyer_id and fulfill_address is not null;
  update v4.messages set text = ''
  where bot_id = p_bot_id and buyer_id = p_buyer_id and text <> '';
  update v4.comments set text = ''
  where bot_id = p_bot_id and buyer_id = p_buyer_id and text <> '';
  delete from v4.buyer_facts where bot_id = p_bot_id and buyer_id = p_buyer_id;
  -- Слова покупателя в делах, их событиях и уведомлениях; суммы и номера остаются.
  update v4.cases set detail = (detail - pii) || jsonb_build_object('forgotten', true)
  where bot_id = p_bot_id and buyer_id = p_buyer_id and detail ?| pii;
  update v4.case_events e set detail = e.detail - pii
  from v4.cases c
  where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and e.bot_id = c.bot_id and e.case_id = c.id
    and e.detail ?| pii;
  update v4.notifications n set params = n.params - pii
  from v4.cases c
  where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and n.bot_id = c.bot_id and n.case_id = c.id
    and n.params ?| pii;
  -- Вопрос покупателя в знаниях и кандидатах в экзамен; ответ продавца остаётся.
  update v4.knowledge k set question = '[обезличено]'
  from v4.cases c
  where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and k.bot_id = c.bot_id and k.case_id = c.id;
  update v4.exam_candidates set question = '[обезличено]', answer = '[обезличено]'
  where bot_id = p_bot_id and buyer_id = p_buyer_id;
  insert into v4.case_events (bot_id, case_id, kind, detail, created_by)
  select p_bot_id, c.id, 'comment', jsonb_build_object('note', 'Покупатель обезличен по просьбе'), p_by
  from v4.cases c where c.bot_id = p_bot_id and c.buyer_id = p_buyer_id and c.status = 'open';
  return true;
end $$;

drop function if exists v4.enqueue_broadcast(uuid, text, text, text);

select v4.bump_schema(91);

-- Проверка (должно вернуть 91 и 0):
-- select v4.schema_version();
-- select count(*) from pg_proc where proname = 'enqueue_broadcast' and pronamespace = 'v4'::regnamespace;
