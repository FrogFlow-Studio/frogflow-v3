/**
 * Таблицы v3 (public) для тестов переноса: только колонки, которые читает
 * `v4.copy_from_public` (миграция 107). Данные каждый тест кладёт сам.
 */
export const PUBLIC_V3 = `
    create table public.bots (id uuid primary key, settings jsonb not null default '{}', modules jsonb,
      vertical text);
    create table public.bot_users (bot_id uuid, user_key text, platform text, telegram_id bigint,
      first_name text, last_name text, language_code text, email text, loyalty_points integer,
      zernio_conversation_id text, zernio_account_id text, created_at timestamptz default now());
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
    create table public.orders (id bigint primary key, bot_id uuid, user_key text, status text,
      country_code text, order_no bigint, display_no bigint, created_at timestamptz default now());
    create table public.order_items (id uuid primary key default gen_random_uuid(), order_id bigint,
      product_id uuid, product_variant_id uuid, bot_id uuid);
    create table public.vip_tariffs (id uuid primary key, bot_id uuid, name text, price numeric, currency text,
      duration_days integer, duration_minutes integer, is_active boolean);
    create table public.app_settings (bot_id uuid, key text, value text);
    create table public.vip_subscriptions (id uuid primary key default gen_random_uuid(), bot_id uuid,
      telegram_id bigint, first_name text, last_name text, tariff_id uuid, status text,
      started_at timestamptz, expires_at timestamptz, created_at timestamptz default now());
`;
