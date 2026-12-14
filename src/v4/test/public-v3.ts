/**
 * Таблицы v3 (public) для тестов переноса: только колонки, которые читает
 * `v4.copy_from_public` (миграция 107) и пишет `v4.copy_to_public` (159), с теми же
 * ограничениями, что в живой базе (ключ покупателя, номер заказа и его триггер,
 * «оплачено» не больше итога). Данные каждый тест кладёт сам.
 */
export const PUBLIC_V3 = `
    create table public.bots (id uuid primary key, settings jsonb not null default '{}', modules jsonb,
      vertical text);
    create table public.bot_users (bot_id uuid, user_key text, platform text, telegram_id bigint,
      first_name text, last_name text, language_code text, email text, loyalty_points integer,
      zernio_conversation_id text, zernio_account_id text, created_at timestamptz default now(),
      unique (bot_id, user_key), check (loyalty_points >= 0));
    create table public.products (id uuid primary key, bot_id uuid, name text, price numeric, currency text,
      is_active boolean, country_prices jsonb, created_at timestamptz default now(), description text,
      fulfillment_kind text default 'digital', stock_quantity integer, category_ids uuid[] default '{}');
    create table public.product_images (id uuid primary key default gen_random_uuid(), bot_id uuid,
      product_id uuid, image_path text, sort_order integer, created_at timestamptz default now());
    create table public.categories (id uuid primary key default gen_random_uuid(), bot_id uuid, name text,
      parent_id uuid, sort_order integer default 0, is_visible boolean default true, created_at timestamptz default now());
    create table public.product_variants (id uuid primary key, bot_id uuid, product_id uuid, name text,
      price numeric, sort_order integer);
    create table public.product_material_files (id uuid primary key default gen_random_uuid(), bot_id uuid,
      product_id uuid, language text, file_path text, file_name text, sort_order integer);
    create table public.payment_methods (id uuid primary key default gen_random_uuid(), bot_id uuid,
      country_code text, currency text, instructions text, is_active boolean);
    create sequence public.orders_id_seq start 1000;
    create table public.orders (id bigint primary key default nextval('public.orders_id_seq'), bot_id uuid,
      user_key text, status text not null default 'awaiting_payment',
      country_code text, order_no bigint not null, display_no bigint, created_at timestamptz not null default now(),
      platform text not null default 'telegram', telegram_id bigint, display_name text, customer_email text,
      total numeric not null default 0, currency text not null default 'KZT', paid_amount numeric not null default 0,
      points_used integer not null default 0, points_earned integer not null default 0,
      fulfillment_kind text not null default 'digital' check (fulfillment_kind in ('digital', 'physical')),
      admin_note text, delivery_lang_choice text, check (paid_amount <= total), check (paid_amount >= 0));
    create unique index orders_bot_order_no_idx on public.orders (bot_id, order_no);
    create table public.order_counters (bot_id uuid primary key, last_no bigint not null default 0);
    create function public.assign_order_no() returns trigger language plpgsql as $$
    declare max_shown bigint;
    begin
      if new.order_no is null and new.bot_id is not null then
        select coalesce(max(display_no), 0) into max_shown from public.orders where bot_id = new.bot_id;
        insert into public.order_counters (bot_id, last_no) values (new.bot_id, max_shown + 1)
        on conflict (bot_id) do update set last_no = greatest(public.order_counters.last_no, max_shown) + 1
        returning last_no into new.order_no;
      end if;
      if new.display_no is null then new.display_no := new.order_no; end if;
      return new;
    end $$;
    create trigger trg_zz_assign_order_no before insert on public.orders
      for each row execute function public.assign_order_no();
    create table public.order_items (id uuid primary key default gen_random_uuid(), order_id bigint not null
      references public.orders (id) on delete cascade, product_id uuid, product_variant_id uuid, bot_id uuid,
      name_snapshot text not null default '', price_snapshot numeric not null default 0,
      quantity integer not null default 1);
    create table public.zernio_logs (id bigint generated always as identity primary key, bot_id uuid,
      event_id text unique, event_type text, status text, payload jsonb);
    create table public.vip_tariffs (id uuid primary key, bot_id uuid, name text, price numeric, currency text,
      duration_days integer, duration_minutes integer, is_active boolean);
    create table public.app_settings (bot_id uuid, key text, value text);
    create table public.vip_subscriptions (id uuid primary key default gen_random_uuid(), bot_id uuid,
      telegram_id bigint, first_name text, last_name text, tariff_id uuid, status text,
      started_at timestamptz, expires_at timestamptz, created_at timestamptz default now(),
      imported boolean not null default false, admin_note text);
`;
