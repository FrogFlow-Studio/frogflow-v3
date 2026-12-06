-- Откат v4/083: исходящее снова не отличает строку канала от входящего.
drop function if exists v4.ensure_buyer_channel(uuid, text, text);
