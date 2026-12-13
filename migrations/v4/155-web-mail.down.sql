-- Откат 155: письма по заказам сайта, имя и почта покупателя сайта, очистка корзин.
drop function if exists v4.order_mail_failed(uuid, uuid, text, text);
drop function if exists v4.claim_order_mail(uuid, uuid, text, text, timestamptz);
drop function if exists v4.web_unpaid_mails(uuid, timestamptz, integer);
drop function if exists v4.web_order_unpaid(uuid, uuid, timestamptz);
drop function if exists v4.set_web_contact(uuid, uuid, text, text);
drop table if exists v4.order_mails;
-- Срок хранения очередей — как в 120 (без корзин с сайта).
create or replace function v4.prune_queues(
  p_now timestamptz default now(), p_limit integer default 5000
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 5000), 50000));
  edge timestamptz := p_now - interval '14 days';
  j integer;
  c integer;
begin
  with d as (
    delete from v4.jobs where id in (
      select id from v4.jobs
       where kind in ('telegram_in', 'zernio_in') and status = 'done'
         and coalesce(done_at, created_at) < edge
       order by id limit lim)
    returning 1)
  select count(*) into j from d;
  with d as (
    delete from v4.inbound_claims where ctid in (
      select ctid from v4.inbound_claims where created_at < edge limit lim)
    returning 1)
  select count(*) into c from d;
  return jsonb_build_object('jobs', j, 'claims', c, 'done', j < lim and c < lim);
end $$;

revoke all on function v4.prune_queues(timestamptz, integer) from public, anon, authenticated, tenant_bot;
grant execute on function v4.prune_queues(timestamptz, integer) to service_role;
update v4.schema_version set version = 154, updated_at = now() where id and version = 155;
