-- Applied 2026-12-09/10, before rename-v3-final.sql, so it uses the names of that time:
-- v2 bullion_forex_rates / bullion_forex_errors (now deprecated_*) -> tmp_bullion_forex_* (now bullion_forex_*).
-- Copies every rate and error from the v2 wide table (bullion_forex_rates, one row per date) into the
-- normalised tmp_ tables (one row per date per item). Copy only: the old tables are not modified.
-- Safe to re-run: existing (rate_date, item_id) / (source_id, error_code) rows are left as they are.

insert into public.tmp_bullion_forex_rates (rate_date, item_id, inr_value, session, source_id, fetched_at)
select day, 1, gold, gold_session, 1, coalesce(metals_checked_at, updated_at) from public.bullion_forex_rates where gold is not null
union all
select day, 2, silver, silver_session, 1, coalesce(metals_checked_at, updated_at) from public.bullion_forex_rates where silver is not null
union all
select day, 3, platinum, platinum_session, case when platinum_source = 'INTL' then 3 else 1 end, coalesce(metals_checked_at, updated_at)
  from public.bullion_forex_rates where platinum is not null
union all
select day, 4, usd, null, 2, coalesce(forex_checked_at, updated_at) from public.bullion_forex_rates where usd is not null
union all
select day, 5, eur, null, 2, coalesce(forex_checked_at, updated_at) from public.bullion_forex_rates where eur is not null
union all
select day, 6, gbp, null, 2, coalesce(forex_checked_at, updated_at) from public.bullion_forex_rates where gbp is not null
on conflict (rate_date, item_id) do nothing;

-- Last successful checks carry over, so the server cache continues where the old function left off.
update public.tmp_bullion_forex_sources s set last_checked_at = c.at
from (
  select 1 as source_id, max(metals_checked_at) as at from public.bullion_forex_rates
  union all
  select 2, max(forex_checked_at) from public.bullion_forex_rates
) c
where s.source_id = c.source_id and s.last_checked_at is null and c.at is not null;

-- Old errors: map the old source names onto the new sources; the old message becomes the response payload.
insert into public.tmp_bullion_forex_errors (source_id, error_code, http_status, request_payload, response_payload, last_seen_at, count)
select case when e.source like 'ibja%' then 1 when e.source like 'frankfurter%' then 2 when e.source like 'gold-api%' then 3 end,
       e.code,
       nullif(substring(e.message from 'HTTP ([0-9]{3})'), '')::smallint,
       substring(e.message from '^(https?://[^:]+(:[0-9]+)?[^: ]*)'),
       left(e.message, 2048),
       e.last_seen_at,
       1
from public.bullion_forex_errors e
where e.source like 'ibja%' or e.source like 'frankfurter%' or e.source like 'gold-api%'
on conflict (source_id, error_code) do nothing;
