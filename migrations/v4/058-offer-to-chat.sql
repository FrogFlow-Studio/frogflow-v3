-- «Отправить товар в чат» (план, неделя 3, идея 11 «выставить счёт в чат»): продавец
-- из открытого разговора выбирает товар — покупателю уходит карточка товара с
-- «Купить», дальше обычное оформление и «Оплатить». Панель (роль арендатора) только
-- ставит задачу offer_card; карточку собирает и шлёт крон v4 под сервисной ролью
-- (адрес покупателя арендатор не читает). Двойной клик — тот же p_ref, одна задача.
-- Итог: queued, repeat, closed (разговор закрыт), no_buyer, no_product.
create or replace function v4.offer_to_case(
  p_bot_id uuid, p_case_id uuid, p_product_id uuid, p_ref text
) returns text language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  c record;
begin
  if coalesce(length(btrim(p_ref)), 0) < 8 or length(p_ref) > 80 then
    raise exception using errcode = 'P0001', message = 'v4:reason_required';
  end if;
  select x.status, x.buyer_id into c from v4.cases x where x.bot_id = p_bot_id and x.id = p_case_id;
  if not found or c.status <> 'open' then return 'closed'; end if;
  if c.buyer_id is null then return 'no_buyer'; end if;
  if not exists (select 1 from v4.products p
                  where p.bot_id = p_bot_id and p.id = p_product_id
                    and p.status = 'active' and p.parent_id is null) then
    return 'no_product';
  end if;
  return case when v4.enqueue_job('offer_card', p_case_id::text || ':' || btrim(p_ref), p_bot_id,
                jsonb_build_object('case_id', p_case_id, 'buyer_id', c.buyer_id,
                                   'product_id', p_product_id))
              then 'queued' else 'repeat' end;
end $$;

revoke all on function v4.offer_to_case(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function v4.offer_to_case(uuid, uuid, uuid, text) to service_role, tenant_bot;

-- Проверка (должна вернуть 1):
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'offer_to_case';
