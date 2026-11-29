-- откат v4/046: выгрузка в Excel уходит.
drop function if exists v4.orders_export(uuid, timestamptz, timestamptz, timestamptz, uuid, integer);
drop function if exists v4.buyers_export(uuid, timestamptz, uuid, integer);
