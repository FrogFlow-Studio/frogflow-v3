-- Оплата, которую книга не приняла (разбор 06.12, 13.8): заказа нет, он чужой
-- или книга отказала. Раньше это открывало «оплата по закрытому заказу» — продавец
-- искал закрытый заказ, которого нет. Своё дело, сразу и с эскалацией оператору.
-- Схема только v4.

insert into v4.case_policies values
  ('payment_unmatched', 'seller', '2 hours', 'remind', '24 hours', 'escalate', false, 'now')
on conflict (kind) do nothing;

-- Проверка (должна вернуть 1):
-- select count(*) from v4.case_policies where kind = 'payment_unmatched';
