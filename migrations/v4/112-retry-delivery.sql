-- v4/112: «Отправить снова» на деле «материал не дошёл» (разбор 06.12, 22.9).
-- Только схема v4, public не трогается. На боевую базу ставит отдельное «да».
--
-- До 112 первый итог выдачи по каналу был окончательным (004: «могло дойти» не
-- повторяем), и у продавца на «Сегодня» была кнопка без действия. Теперь продавец
-- сам решает повторить. Дело блокируется (for update), и пока по доступу стоит
-- или идёт задача deliver, второе нажатие отвечает already: двойной клик и два
-- окна дают одну задачу. Иначе ставится новая задача, неудачный итог и отметка
-- «начали отправлять» снимаются, и задача выдаёт заново; удачная выдача
-- закрывает дело (delivery_result), неудачная оставляет его открытым для нового
-- повтора.
-- Выданное (sent) не трогается: дело с выданным материалом повтора не даёт.

create or replace function v4.retry_delivery(p_bot_id uuid, p_case_id uuid, p_by text)
returns text language plpgsql security definer set search_path = v4, pg_temp as $$
declare
  c v4.cases;
  aid uuid;
begin
  if v4.current_bot_id() is not null and p_bot_id is distinct from v4.current_bot_id() then
    raise exception using errcode = 'P0001', message = 'v4:foreign_bot';
  end if;
  select * into c from v4.cases
   where bot_id = p_bot_id and id = p_case_id and kind = 'delivery_failed' and status = 'open'
   for update;
  if not found then return 'not_found'; end if;
  aid := nullif(c.detail ->> 'access_id', '')::uuid;
  if aid is null or not exists (
    select 1 from v4.access where id = aid and bot_id = p_bot_id and status = 'active'
  ) then return 'no_access'; end if;
  if exists (select 1 from v4.deliveries where access_id = aid and status = 'sent') then
    return 'already';
  end if;
  if exists (
    select 1 from v4.jobs
     where kind = 'deliver' and status in ('queued', 'running') and bot_id = p_bot_id
       and payload ->> 'access_id' = aid::text
  ) then return 'already'; end if;
  if not v4.enqueue_job('deliver', 'deliver:' || aid || ':retry:' || p_case_id || ':' || clock_timestamp(),
                        p_bot_id, jsonb_build_object('access_id', aid, 'retry_by', p_by)) then
    return 'already';
  end if;
  delete from v4.deliveries where access_id = aid and status <> 'sent';
  delete from v4.delivery_claims where access_id = aid;
  return 'queued';
end $$;

revoke all on function v4.retry_delivery(uuid, uuid, text) from public, anon, authenticated;
grant execute on function v4.retry_delivery(uuid, uuid, text) to service_role, tenant_bot;

select v4.bump_schema(112);

-- Проверка (должно вернуть 112 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'retry_delivery';
