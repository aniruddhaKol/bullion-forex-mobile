-- Bullion Forex schema v3 (live since 2026-12-10): normalised tables.
-- items and sources are lookups; rates has one row per date per item; errors has one row per source and code.
-- The v2 wide tables were kept as deprecated_bullion_forex_rates / deprecated_bullion_forex_errors (see migrate-v2-to-v3.sql, rename-v3-final.sql).

create table if not exists public.bullion_forex_items (
  item_id    smallint primary key,
  code       text not null unique,                 -- API key: gold, silver, platinum, usd, eur, gbp
  name       text not null,
  unit       text not null,                        -- what inr_value means for this item
  kind       text not null check (kind in ('metal', 'fx')),
  sort_order smallint not null
);

create table if not exists public.bullion_forex_sources (
  source_id       smallint primary key,
  code            text not null unique,            -- ibja, frankfurter, gold-api
  name            text not null,
  url             text not null,
  ttl_minutes     integer not null check (ttl_minutes > 0),  -- server cache: re-check after this long
  last_checked_at timestamptz                      -- last successful check (rate may be unchanged)
);

create table if not exists public.bullion_forex_rates (
  rate_date  date not null,                        -- date the rate was published for
  item_id    smallint not null references public.bullion_forex_items (item_id),
  inr_value  numeric(12,4) not null check (inr_value > 0),
  session    text check (session in ('AM', 'PM')), -- IBJA session; null for forex and international platinum
  source_id  smallint not null references public.bullion_forex_sources (source_id),
  fetched_at timestamptz not null default now(),
  primary key (rate_date, item_id)
);
create index if not exists bullion_forex_rates_item_date on public.bullion_forex_rates (item_id, rate_date desc);

-- One row per distinct error (source + code); a repeat refreshes the payloads, time and count.
create table if not exists public.bullion_forex_errors (
  source_id        smallint not null references public.bullion_forex_sources (source_id),
  error_code       text not null,                  -- app-facing code, e.g. E101
  http_status      smallint,                       -- null for timeouts and parse errors
  request_payload  text,
  response_payload text check (char_length(response_payload) <= 2048),  -- first 2 KB only
  last_seen_at     timestamptz not null default now(),
  count            integer not null default 1 check (count > 0),
  primary key (source_id, error_code)
);

insert into public.bullion_forex_items (item_id, code, name, unit, kind, sort_order) values
  (1, 'gold',     'Gold 24K (999)', 'INR per 10 g',  'metal', 1),
  (2, 'silver',   'Silver 999',     'INR per 100 g', 'metal', 2),
  (3, 'platinum', 'Platinum 999',   'INR per 10 g',  'metal', 3),
  (4, 'usd',      'US Dollar',      'INR per 1 USD', 'fx',    4),
  (5, 'eur',      'Euro',           'INR per 1 EUR', 'fx',    5),
  (6, 'gbp',      'Pound Sterling', 'INR per 1 GBP', 'fx',    6)
on conflict (item_id) do nothing;

insert into public.bullion_forex_sources (source_id, code, name, url, ttl_minutes) values
  (1, 'ibja',        'IBJA (India Bullion and Jewellers Association)', 'https://www.ibjarates.com/',          60),
  (2, 'frankfurter', 'Frankfurter (ECB reference rates)',              'https://api.frankfurter.dev/v1/',     360),
  (3, 'gold-api',    'Gold API (international platinum, fallback)',    'https://api.gold-api.com/price/XPT', 60)
on conflict (source_id) do nothing;

-- Only the edge function (secret key) uses these tables.
alter table public.bullion_forex_items   enable row level security;
alter table public.bullion_forex_sources enable row level security;
alter table public.bullion_forex_rates   enable row level security;
alter table public.bullion_forex_errors  enable row level security;
revoke all on public.bullion_forex_items, public.bullion_forex_sources, public.bullion_forex_rates, public.bullion_forex_errors from anon, authenticated;
grant select, insert, update on public.bullion_forex_items, public.bullion_forex_sources, public.bullion_forex_rates, public.bullion_forex_errors to service_role;

-- Helpers for the v3 (normalised) edge function. Service role only.

-- Latest rate per item (one query for the dashboard).
create or replace view public.bullion_forex_latest with (security_invoker = true) as
select distinct on (item_id) rate_date, item_id, inr_value, session, source_id, fetched_at
from public.bullion_forex_rates
order by item_id, rate_date desc;
revoke all on public.bullion_forex_latest from anon, authenticated;
grant select on public.bullion_forex_latest to service_role;

-- One row per distinct error (source + code): a repeat refreshes status, payloads and time, and counts up.
create or replace function public.bullion_forex_log_error(
  p_source_id smallint, p_error_code text, p_http_status smallint, p_request text, p_response text)
returns void language sql security invoker set search_path = public as $$
  insert into public.bullion_forex_errors (source_id, error_code, http_status, request_payload, response_payload, last_seen_at, count)
  values (p_source_id, p_error_code, p_http_status, p_request, left(p_response, 2048), now(), 1)
  on conflict (source_id, error_code) do update
    set http_status = excluded.http_status, request_payload = excluded.request_payload,
        response_payload = excluded.response_payload, last_seen_at = now(),
        count = public.bullion_forex_errors.count + 1;
$$;
revoke execute on function public.bullion_forex_log_error(smallint, text, smallint, text, text) from public, anon, authenticated;
grant execute on function public.bullion_forex_log_error(smallint, text, smallint, text, text) to service_role;
