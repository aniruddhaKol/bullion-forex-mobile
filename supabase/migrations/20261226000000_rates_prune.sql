-- Keep the rates table small: per item only the rows the trend views use.
-- Kept: the last 10 rate dates, and the last date of each of the last 10 weeks, 10 months and 10 years.
-- The edge function calls bullion_forex_prune() after every save, so a newer rate replaces the older one
-- of the same week / month / year. Applied 2026-12-26.

create or replace function public.bullion_forex_prune()
returns integer
language sql
security definer
set search_path = public
as $$
    with r as (
        select
            rate_date,
            item_id,
            dense_rank() over (partition by item_id order by rate_date desc) as day_n,
            row_number() over (partition by item_id, date_trunc('week', rate_date) order by rate_date desc) as week_last,
            dense_rank() over (partition by item_id order by date_trunc('week', rate_date) desc) as week_n,
            row_number() over (partition by item_id, date_trunc('month', rate_date) order by rate_date desc) as month_last,
            dense_rank() over (partition by item_id order by date_trunc('month', rate_date) desc) as month_n,
            row_number() over (partition by item_id, date_trunc('year', rate_date) order by rate_date desc) as year_last,
            dense_rank() over (partition by item_id order by date_trunc('year', rate_date) desc) as year_n
        from public.bullion_forex_rates
    ),
    gone as (
        delete from public.bullion_forex_rates b
        using r
        where b.item_id = r.item_id
            and b.rate_date = r.rate_date
            and not (
                r.day_n <= 10
                or (r.week_last = 1 and r.week_n <= 10)
                or (r.month_last = 1 and r.month_n <= 10)
                or (r.year_last = 1 and r.year_n <= 10)
            )
        returning 1
    )
    select count(*)::integer from gone
$$;

revoke execute on function public.bullion_forex_prune() from public, anon, authenticated;
grant execute on function public.bullion_forex_prune() to service_role;
