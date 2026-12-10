-- Bullion Forex: one row per rate date (IST) holding the 6 rates published for that date, and unique upstream errors.
-- v2 (2026-12-08): rows keyed by rate date for trends; replaces the v1 fetch-day layout.
drop table if exists public.bullion_forex_rates;
create table public.bullion_forex_rates (
  day                date primary key,   -- date the rates were published for
  gold               numeric(12,2),      -- INR per 10 g, 999 (IBJA)
  gold_session       text,               -- AM or PM
  silver             numeric(12,2),      -- INR per 100 g, 999 (IBJA)
  silver_session     text,
  platinum           numeric(12,2),      -- INR per 10 g, 999
  platinum_session   text,
  platinum_source    text,               -- IBJA or INTL (international spot fallback)
  usd                numeric(10,4),      -- INR per 1 unit (ECB reference via Frankfurter)
  eur                numeric(10,4),
  gbp                numeric(10,4),
  metals_checked_at  timestamptz,        -- set on the row for the IST day of each IBJA check (cache)
  forex_checked_at   timestamptz,
  updated_at         timestamptz not null default now()
);

-- One row per distinct error (source + code); a repeat only refreshes message and last_seen_at.
create table if not exists public.bullion_forex_errors (
  source       text not null,
  code         text not null,
  message      text,
  last_seen_at timestamptz not null default now(),
  primary key (source, code)
);

-- Only the edge function (secret key) touches these tables.
alter table public.bullion_forex_rates  enable row level security;
alter table public.bullion_forex_errors enable row level security;
revoke all on public.bullion_forex_rates, public.bullion_forex_errors from anon, authenticated;
grant select, insert, update on public.bullion_forex_rates, public.bullion_forex_errors to service_role;
