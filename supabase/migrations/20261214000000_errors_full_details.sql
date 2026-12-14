-- Error log: keep as much as possible for later analysis.
-- Still one row per (source, error code) holding the latest occurrence, plus first_seen_at and count.
-- Applied 2026-12-14: step 1 before deploying the function, step 2 (drop the old logger) after.

-- Step 1 ---------------------------------------------------------------------------------------------------------

alter table public.bullion_forex_errors
    add column if not exists first_seen_at timestamptz,
    add column if not exists error_message text,                -- exception / failure message
    add column if not exists error_stack text,                  -- stack trace, when there is one
    add column if not exists request_method text,
    add column if not exists request_headers jsonb,             -- headers the function sent upstream
    add column if not exists response_headers jsonb,            -- headers the upstream returned
    add column if not exists duration_ms integer,               -- time of the failed upstream call
    add column if not exists context jsonb;                     -- function version, IST time, triggering call,
                                                                -- client user-agent, source cache and parse state
update public.bullion_forex_errors
set first_seen_at = coalesce(first_seen_at, last_seen_at);
alter table public.bullion_forex_errors
    alter column first_seen_at set default now(),
    alter column first_seen_at set not null;

-- Whole upstream responses (the IBJA page is about 160 KB), up to 512 KB.
alter table public.bullion_forex_errors
    drop constraint if exists bullion_forex_errors_response_payload_check;
alter table public.bullion_forex_errors
    add constraint bullion_forex_errors_response_payload_check
    check (char_length(response_payload) <= 524288);

-- Failures inside the function itself (database, unexpected exceptions, bad requests).
insert into public.bullion_forex_sources (source_id, code, name, url, ttl_minutes)
values (4, 'internal', 'Bullion Forex function and database', 'internal', 1440)
on conflict (source_id) do nothing;

-- Logger taking one JSON object; a repeat refreshes every detail and counts up, first_seen_at is kept.
create or replace function public.bullion_forex_log_error(p jsonb)
returns void
language sql
security invoker
set search_path = public
as $$
    insert into public.bullion_forex_errors (
        source_id, error_code, http_status, request_method, request_payload, request_headers,
        response_headers, response_payload, duration_ms, error_message, error_stack, context,
        first_seen_at, last_seen_at, count
    )
    values (
        (p ->> 'source_id')::smallint,
        p ->> 'error_code',
        (p ->> 'http_status')::smallint,
        p ->> 'request_method',
        p ->> 'request',
        p -> 'request_headers',
        p -> 'response_headers',
        left(p ->> 'response', 524288),
        (p ->> 'duration_ms')::integer,
        left(p ->> 'error_message', 4000),
        left(p ->> 'error_stack', 8000),
        p -> 'context',
        now(),
        now(),
        1
    )
    on conflict (source_id, error_code) do update
    set http_status = excluded.http_status,
        request_method = excluded.request_method,
        request_payload = excluded.request_payload,
        request_headers = excluded.request_headers,
        response_headers = excluded.response_headers,
        response_payload = excluded.response_payload,
        duration_ms = excluded.duration_ms,
        error_message = excluded.error_message,
        error_stack = excluded.error_stack,
        context = excluded.context,
        last_seen_at = now(),
        count = public.bullion_forex_errors.count + 1;
$$;
revoke execute on function public.bullion_forex_log_error(jsonb) from public, anon, authenticated;
grant execute on function public.bullion_forex_log_error(jsonb) to service_role;

-- Step 2 (after the new function is deployed) ------------------------------------------------------------------

drop function if exists public.bullion_forex_log_error(smallint, text, smallint, text, text);
