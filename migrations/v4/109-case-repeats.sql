-- v4/109: повтор дела виден продавцу (разбор 06.12, 8.12).
-- Только схема v4, public не трогается. Подпись open_case та же — права остаются.
--
-- Дело с тем же ключом, пока открыто, не дублируется (так и было), но раньше
-- повтор оставался только событием 'repeated' в истории, и на карточке его не
-- было видно. Теперь open_case на повторе прибавляет detail.repeats и ставит
-- detail.repeated_at. open_case работает с правами вызывающего, поэтому
-- арендатору — право менять detail своего дела (строки — по tenant_isolation).

create or replace function v4.open_case(
  p_bot_id uuid, p_kind text, p_dedupe_key text, p_created_by text,
  p_buyer_id uuid default null, p_order_id uuid default null,
  p_detail jsonb default '{}'::jsonb, p_now timestamptz default now()
) returns table (case_id uuid, created boolean) language plpgsql as $$
declare
  pol v4.case_policies;
  cid uuid;
  due timestamptz;
begin
  select * into pol from v4.case_policies where kind = p_kind;
  if not found then raise exception using errcode = 'P0001', message = 'v4:unknown_case_kind'; end if;
  due := case when pol.work_hours
    then v4.add_work_hours(p_bot_id, p_now, extract(epoch from pol.first_after) / 3600)
    else p_now + pol.first_after end;
  insert into v4.cases (bot_id, kind, dedupe_key, owner, due_at, buyer_id, order_id, detail, created_by, created_at)
  values (p_bot_id, p_kind, p_dedupe_key, pol.owner, due, p_buyer_id, p_order_id, p_detail, p_created_by, p_now)
  on conflict (bot_id, kind, dedupe_key) where status = 'open' do nothing
  returning id into cid;
  if cid is null then
    select c.id into cid from v4.cases c
    where c.bot_id = p_bot_id and c.kind = p_kind and c.dedupe_key = p_dedupe_key and c.status = 'open';
    insert into v4.case_events (bot_id, case_id, kind, detail, created_by)
    values (p_bot_id, cid, 'repeated', p_detail, p_created_by);
    -- Повтор виден на карточке дела (8.12): сколько раз и когда последний.
    -- Детали первого события не трогаем, счёт — маленькое поле в detail.
    update v4.cases c
       set detail = c.detail || jsonb_build_object(
             'repeats', coalesce((c.detail->>'repeats')::int, 0) + 1,
             'repeated_at', p_now)
     where c.id = cid;
    return query select cid, false;
    return;
  end if;
  insert into v4.case_events (bot_id, case_id, kind, detail, created_by)
  values (p_bot_id, cid, 'opened', p_detail, p_created_by);
  perform v4.notify(p_bot_id, pol.owner, pol.urgency, 'case_opened:' || p_kind, 'case:' || cid || ':opened',
                    cid, p_order_id, p_detail) where pol.owner <> 'bot';
  return query select cid, true;
end $$;


grant update (detail) on v4.cases to tenant_bot;

select v4.bump_schema(109);

-- Проверка (после применения): повтор пишет счётчик, право на detail выдано.
--   select pg_get_functiondef('v4.open_case'::regproc) like '%repeats%';
--   select privilege_type from information_schema.column_privileges
--    where table_schema = 'v4' and table_name = 'cases' and column_name = 'detail'
--      and grantee = 'tenant_bot';
