-- v4/102: промокоды кириллицей (разбор 24.2). В v3 код — любой текст в верхнем
-- регистре («ВЕСНА», «ЖАЗ20»); v4 принимала только латиницу, и такие коды при
-- переносе пропускались. Теперь — латиница, кириллица (рус., каз., узб., кырг.),
-- цифры, _ и -. Верхний регистр ставит код приложения (toUpperCase), SQL сверяет.
-- Схема только v4.

alter table v4.promo_codes drop constraint if exists promo_codes_code_check;
alter table v4.promo_codes add constraint promo_codes_code_check
  check (code ~ '^[A-Z0-9А-ЯЁӘҒҚҢӨҰҮҺІЎҲ_-]{3,32}$');

create or replace function v4.create_promo(
  p_bot_id uuid, p_code text, p_kind text, p_value bigint, p_currency text,
  p_max_uses integer, p_once boolean, p_expires_at timestamptz, p_by text
) returns jsonb language plpgsql security invoker set search_path = v4, pg_temp as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_id bigint;
  -- Валюта фиксированной скидки: указанная или основная валюта магазина.
  v_cur text := coalesce(nullif(upper(btrim(coalesce(p_currency, ''))), ''),
                         (select base_currency from v4.shops where bot_id = p_bot_id));
begin
  if v_code !~ '^[A-Z0-9А-ЯЁӘҒҚҢӨҰҮҺІЎҲ_-]{3,32}$' or p_kind not in ('percent', 'fixed') or coalesce(p_value, 0) <= 0
     or (p_kind = 'percent' and p_value > 100)
     or (p_kind = 'fixed' and coalesce(v_cur, '') !~ '^[A-Z]{3}$')
     or (p_max_uses is not null and p_max_uses <= 0) then
    return jsonb_build_object('ok', false, 'reason', 'bad');
  end if;
  insert into v4.promo_codes (bot_id, code, kind, value, currency, max_uses, once_per_buyer,
                              expires_at, created_by)
  values (p_bot_id, v_code, p_kind, p_value, case when p_kind = 'fixed' then v_cur end,
          p_max_uses, coalesce(p_once, false), p_expires_at, p_by)
  on conflict (bot_id, code) do nothing
  returning id into v_id;
  if v_id is null then return jsonb_build_object('ok', false, 'reason', 'taken'); end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

select v4.bump_schema(102);

-- Проверка (должно вернуть 102 и true):
-- select v4.schema_version();
-- select 'ВЕСНА20' ~ '^[A-Z0-9А-ЯЁӘҒҚҢӨҰҮҺІЎҲ_-]{3,32}$';
