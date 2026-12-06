-- Откат v4/081: чтение каталога для витрины убрано (витрина снова читает v3).
drop function if exists v4.store_products(uuid);
