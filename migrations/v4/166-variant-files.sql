-- v4/166: файлы вариантов из v3 (находка 14.12, сверка с живыми магазинами).
--
-- В v3 файл варианта цифрового товара лежит в app_settings
-- «variant_materials:<товар>» — JSON {вариант: {filePath, fileName, language}}, где
-- ключ — id варианта или его название (без учёта регистра). Если у варианта свой
-- файл, покупатель получает только его. Перенос (107) копировал варианты товарами
-- v4, но их файлы — нет: покупатель варианта получал бы все файлы родителя. У
-- живого магазина так заведено 72 файла на 33 варианта. Теперь:
--  * carry_variant_files_from_public — копия этих файлов в v4.product_files
--    варианта (id из пути, повтор безопасен); только service_role;
--  * как в v3, у варианта один файл: по id, иначе по названию; ключ, который ни
--    одному варианту не достался (вариант удалён, переименован или файл лишний),
--    не копируется и считается в ответе как «unmatched».
-- Схема public не меняется (читается только при переносе). Файлы 001–165 не меняем.

create or replace function v4.carry_variant_files_from_public(p_bot_id uuid) returns jsonb
language plpgsql as $$
declare
  s record;
  m jsonb;
  v record;
  e record;
  used text[];
  n_copied integer := 0;
  n_unmatched integer := 0;
  n_bad integer := 0;
  ins integer;
begin
  for s in
    select a.key, a.value from public.app_settings a
    where a.bot_id = p_bot_id and a.key like 'variant_materials:%'
    order by a.key
  loop
    begin
      m := s.value::jsonb;
    exception when others then
      n_bad := n_bad + 1;
      continue;
    end;
    if jsonb_typeof(m) <> 'object' then continue; end if;
    used := '{}';
    for v in
      select p.id, p.variant_label from v4.products p
      where p.bot_id = p_bot_id
        and p.parent_id::text = substr(s.key, length('variant_materials:') + 1)
      order by p.id
    loop
      -- Как resolveVariantMaterial v3: один файл на вариант — по id, иначе по
      -- названию как есть, иначе по названию без учёта регистра.
      select j.k, j.val into e from jsonb_each(m) as j(k, val)
      where jsonb_typeof(j.val) = 'object' and coalesce(btrim(j.val ->> 'filePath'), '') <> ''
        and (j.k = v.id::text or j.k = btrim(v.variant_label)
             or lower(btrim(j.k)) = lower(btrim(v.variant_label)))
      order by case when j.k = v.id::text then 0 when j.k = btrim(v.variant_label) then 1 else 2 end, j.k
      limit 1;
      if not found then continue; end if;
      used := used || e.k;
      insert into v4.product_files (id, bot_id, product_id, language, storage_path, file_name, sort)
      values (
        md5('v4varfile:' || v.id::text || ':' || btrim(e.val ->> 'filePath'))::uuid,
        p_bot_id, v.id,
        case when e.val ->> 'language' in ('ru', 'kk', 'en', 'uz') then e.val ->> 'language' end,
        btrim(e.val ->> 'filePath'),
        coalesce(nullif(btrim(e.val ->> 'fileName'), ''), btrim(e.val ->> 'filePath')),
        0)
      on conflict (id) do nothing;
      get diagnostics ins = row_count;
      n_copied := n_copied + ins;
    end loop;
    select n_unmatched + count(*) into n_unmatched from jsonb_each(m) as j(k, val)
    where jsonb_typeof(j.val) = 'object' and coalesce(btrim(j.val ->> 'filePath'), '') <> ''
      and not (j.k = any (used));
  end loop;
  return jsonb_build_object('copied', n_copied, 'unmatched', n_unmatched, 'bad', n_bad);
end $$;

revoke all on function v4.carry_variant_files_from_public(uuid) from public, anon, authenticated, tenant_bot;
grant execute on function v4.carry_variant_files_from_public(uuid) to service_role;

select v4.bump_schema(166);

-- Проверка (должно вернуть 166 и 1):
-- select v4.schema_version();
-- select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'v4' and p.proname = 'carry_variant_files_from_public';
