-- v4/113: перенос истории консультанта v3 из всех каналов (разбор v4, п. 24.3).
-- Только схема v4. Применяет Яков после 112.
--
-- 022 переносил историю только покупателям Telegram (по telegram_id). Теперь план
-- шлёт канал и id так же, как copy_from_public (107) заводит buyer_channels:
-- `ig_…` — Instagram, `wa_…` — WhatsApp, `tg_…` — Telegram. Реплики пишутся в
-- канал покупателя. Старый план (только telegram_id) работает как раньше.
-- Не найденный покупатель уходит в missing_buyers как «канал:id».

create or replace function v4.transfer_from_v3(p_bot_id uuid, p_plan jsonb, p_now timestamptz default now())
returns jsonb language plpgsql as $$
declare
  k jsonb;
  h jsonb;
  m jsonb;
  buyer uuid;
  ch text;
  ext text;
  i integer;
  n_knowledge integer := 0;
  n_products integer := 0;
  n_history integer := 0;
  n_blocked integer := 0;
  missing text[] := '{}';
begin
  if not exists (select 1 from v4.shops where bot_id = p_bot_id) then
    raise exception using errcode = 'P0001', message = 'v4:shop_not_found';
  end if;
  if not v4.ai_features_valid(coalesce(p_plan -> 'features', '{}'::jsonb)) then
    raise exception using errcode = 'P0001', message = 'v4:bad_status';
  end if;

  -- Анкета: перенесённые поля поверх (новые поля v4 продавец заполняет сам), язык, флажки.
  update v4.shops set
    seller_profile = seller_profile || coalesce(p_plan -> 'profile', '{}'::jsonb),
    default_lang = coalesce(p_plan ->> 'default_lang', default_lang),
    ai_features = ai_features || coalesce(p_plan -> 'features', '{}'::jsonb),
    ai_features_rev = ai_features_rev + 1
  where bot_id = p_bot_id;

  for k in select * from jsonb_array_elements(coalesce(p_plan -> 'knowledge', '[]'::jsonb)) loop
    if not exists (select 1 from v4.knowledge x
                   where x.bot_id = p_bot_id and x.question = k ->> 'question' and x.answer = k ->> 'answer') then
      insert into v4.knowledge (bot_id, question, answer, source, created_by, needs_review, created_at)
      values (p_bot_id, k ->> 'question', k ->> 'answer', 'manual', 'v3',
              coalesce((k ->> 'needs_review')::boolean, false) or v4.knowledge_risky(k ->> 'answer'), p_now);
      n_knowledge := n_knowledge + 1;
    end if;
  end loop;

  for k in select * from jsonb_array_elements(coalesce(p_plan -> 'product_texts', '[]'::jsonb)) loop
    update v4.products p set
      description = coalesce(nullif(p.description, ''), k ->> 'description'),
      photo_paths = case when cardinality(p.photo_paths) > 0 then p.photo_paths
                         else array(select jsonb_array_elements_text(coalesce(k -> 'photos', '[]'::jsonb))) end,
      keywords = (select coalesce(array_agg(distinct w order by w), '{}')
                  from unnest(p.keywords || array(select jsonb_array_elements_text(coalesce(k -> 'keywords', '[]'::jsonb)))) w)
    where p.bot_id = p_bot_id and p.id = (k ->> 'product_id')::uuid;
    if found then n_products := n_products + 1; end if;
  end loop;

  for h in select * from jsonb_array_elements(coalesce(p_plan -> 'histories', '[]'::jsonb)) loop
    -- Канал и id: новый план шлёт channel/external_id, старый — только telegram_id.
    ch := coalesce(h ->> 'channel', 'telegram');
    ext := coalesce(h ->> 'external_id', h ->> 'telegram_id');
    if ch not in ('telegram', 'instagram', 'whatsapp') or ext is null then
      raise exception using errcode = 'P0001', message = 'v4:bad_status';
    end if;
    buyer := null;
    select c.buyer_id into buyer from v4.buyer_channels c
    where c.bot_id = p_bot_id and c.channel = ch and c.external_id = ext;
    if buyer is null then
      missing := missing || (ch || ':' || ext);
      continue;
    end if;
    if exists (select 1 from v4.messages x where x.bot_id = p_bot_id and x.buyer_id = buyer and x.source = 'v3') then
      continue;
    end if;
    i := 0;
    for m in select * from jsonb_array_elements(h -> 'messages') loop
      i := i + 1;
      -- Старше настоящих сообщений, по порядку: модель видит их первыми.
      insert into v4.messages (bot_id, buyer_id, channel, direction, author, mode, text, source, created_at)
      values (p_bot_id, buyer, ch, m ->> 'direction',
              case when m ->> 'direction' = 'in' then 'buyer' else 'bot' end, 'live',
              left(m ->> 'text', 8000), 'v3', p_now - interval '1 hour' + i * interval '1 millisecond');
    end loop;
    n_history := n_history + 1;
  end loop;

  with b as (
    update v4.buyers u set blocked_at = p_now, blocked_by = 'v3'
    from v4.buyer_channels c
    where c.bot_id = p_bot_id and c.channel = 'telegram'
      and c.external_id = any (array(select jsonb_array_elements_text(coalesce(p_plan -> 'blocked_telegram_ids', '[]'::jsonb))))
      and u.bot_id = c.bot_id and u.id = c.buyer_id and u.blocked_at is null
    returning 1)
  select count(*) into n_blocked from b;

  return jsonb_build_object('knowledge', n_knowledge, 'products', n_products, 'histories', n_history,
                            'blocked', n_blocked, 'missing_buyers', to_jsonb(missing));
end $$;

revoke all on function v4.transfer_from_v3(uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function v4.transfer_from_v3(uuid, jsonb, timestamptz) to service_role;

select v4.bump_schema(113);

-- Проверка (должно вернуть 113 и true):
-- select v4.schema_version();
-- select pg_get_functiondef('v4.transfer_from_v3(uuid, jsonb, timestamptz)'::regprocedure) like '%external_id%';
