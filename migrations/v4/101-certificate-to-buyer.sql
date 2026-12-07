-- v4/101: сертификат об окончании курса доходит до покупателя (разбор 18.1, 22.3).
-- Раньше issue_certificate писал строку, панель показывала текст «Сертификат / имя»,
-- а покупатель ничего не получал. Теперь выдача ставит покупателю уведомление
-- (одно на курс: ключ — покупатель и товар). Схема только v4.

create or replace function v4.certificate_to_buyer() returns trigger
language plpgsql security definer set search_path = v4, pg_temp as $$
declare t text;
begin
  select p.title into t from v4.products p where p.bot_id = new.bot_id and p.id = new.product_id;
  perform v4.notify(new.bot_id, 'buyer', 'now', 'certificate',
    'certificate:' || new.buyer_id || ':' || new.product_id, null, null,
    jsonb_build_object('buyer_id', new.buyer_id, 'holder', new.holder,
                       'title', coalesce(t, ''), 'product_id', new.product_id));
  return new;
end $$;

drop trigger if exists certificates_to_buyer on v4.certificates;
create trigger certificates_to_buyer after insert on v4.certificates
  for each row execute function v4.certificate_to_buyer();

revoke all on function v4.certificate_to_buyer() from public, anon, authenticated, tenant_bot;

select v4.bump_schema(101);

-- Проверка (должно вернуть 101 и 1):
-- select v4.schema_version();
-- select count(*) from pg_trigger where tgname = 'certificates_to_buyer';
