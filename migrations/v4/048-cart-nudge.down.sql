-- Откат 048: функция напоминания и индекс. Отметки nudged_at остаются (колонка из 020).
drop function if exists v4.nudge_offers(uuid, integer, timestamptz);
drop index if exists v4.offers_nudge;
