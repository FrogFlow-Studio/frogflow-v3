-- Откат v4/080: дело «оплата не найдена» убирается, если таких дел нет.
delete from v4.case_policies p
 where p.kind = 'payment_unmatched'
   and not exists (select 1 from v4.cases c where c.kind = p.kind);
