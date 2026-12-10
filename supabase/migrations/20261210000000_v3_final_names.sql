-- Final names for the v3 schema (applied 2026-12-10). One transaction.
-- Old v2 tables are kept as deprecated_* (data before the migration); the tmp_* v3 objects get their final names.
begin;

alter table public.bullion_forex_rates  rename to deprecated_bullion_forex_rates;
alter table public.bullion_forex_errors rename to deprecated_bullion_forex_errors;

alter table public.tmp_bullion_forex_items   rename to bullion_forex_items;
alter table public.tmp_bullion_forex_sources rename to bullion_forex_sources;
alter table public.tmp_bullion_forex_rates   rename to bullion_forex_rates;
alter table public.tmp_bullion_forex_errors  rename to bullion_forex_errors;
alter view  public.tmp_bullion_forex_latest  rename to bullion_forex_latest;
alter index public.tmp_bullion_forex_rates_item_date rename to bullion_forex_rates_item_date;

-- Constraint names (and their indexes): old ones get the deprecated_ prefix first, then tmp_ is dropped from the new ones.
do $$
declare r record;
begin
  for r in select c.conname, t.relname from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
           where n.nspname = 'public' and t.relname like 'deprecated_bullion_forex_%' and c.conname like 'bullion_forex_%' loop
    execute format('alter table public.%I rename constraint %I to %I', r.relname, r.conname, 'deprecated_' || r.conname);
  end loop;
  for r in select c.conname, t.relname from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
           where n.nspname = 'public' and t.relname like 'bullion_forex_%' and c.conname like 'tmp_%' loop
    execute format('alter table public.%I rename constraint %I to %I', r.relname, r.conname, substr(r.conname, 5));
  end loop;
end $$;

-- The error logger refers to the table by name, so it is recreated under its final name.
drop function public.tmp_bullion_forex_log_error(smallint, text, smallint, text, text);
create function public.bullion_forex_log_error(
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

commit;
