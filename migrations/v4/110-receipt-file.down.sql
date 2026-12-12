-- Откат v4/110: путь чека убрать, столбец и функцию с байтами вернуть (как в 035).

drop function if exists v4.receipt_file(uuid, uuid);

alter table v4.receipts add column if not exists body bytea;

-- Чек хранит байты. Пустой файл не пишется.
create or replace function v4.submit_receipt_file(
  p_bot_id uuid, p_order_id uuid, p_storage_path text, p_fingerprint text,
  p_body_hex text, p_hint text default null, p_created_by text default 'bot'
) returns v4.receipts language plpgsql as $$
declare
  o v4.orders;
  prev_no bigint;
  reason text := p_hint;
  r v4.receipts;
  raw bytea;
begin
  if coalesce(p_body_hex, '') = '' then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  raw := decode(p_body_hex, 'hex');
  if octet_length(raw) = 0 then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;
  select * into o from v4.orders where id = p_order_id and bot_id = p_bot_id;
  if not found then raise exception using errcode = 'P0001', message = 'v4:order_not_found'; end if;
  select o2.no into prev_no from v4.receipts rc join v4.orders o2 on o2.id = rc.order_id
  where rc.bot_id = p_bot_id and rc.fingerprint = lower(p_fingerprint)
  order by rc.submitted_at, rc.id limit 1;
  if prev_no is not null then
    reason := concat_ws('; ', 'тот же чек уже был в заказе №' || prev_no, reason);
  end if;
  insert into v4.receipts (bot_id, order_id, storage_path, fingerprint, suspicious_reason, body)
  values (p_bot_id, o.id, p_storage_path, lower(p_fingerprint), reason, raw)
  returning * into r;
  insert into v4.order_events (bot_id, order_id, kind, detail, created_by)
  values (p_bot_id, o.id, 'receipt_submitted',
          jsonb_build_object('receipt_id', r.id, 'suspicious', reason, 'bytes', octet_length(raw)),
          p_created_by);
  return r;
end $$;

revoke all on function v4.submit_receipt_file(uuid, uuid, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function v4.submit_receipt_file(uuid, uuid, text, text, text, text, text)
  to service_role, tenant_bot;

update v4.schema_version set version = 109, updated_at = now() where id and version = 110;
