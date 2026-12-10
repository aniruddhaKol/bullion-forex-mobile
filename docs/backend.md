# Backend (Supabase)

One Edge Function, `bullion-forex`, collects the rates and serves the app, the widget and the Zepp watch app. It needs no key (`--no-verify-jwt`); only the function, with the service role, can read or write the tables.

## Tables

| Table | Holds |
| --- | --- |
| `bullion_forex_items` | the six items: code, name, unit, kind (metal / fx), sort order |
| `bullion_forex_sources` | IBJA, Frankfurter (ECB) and Gold API: URL, cache time (`ttl_minutes`), last successful check |
| `bullion_forex_rates` | one row per date per item: value in rupees, AM/PM session, source, fetch time |
| `bullion_forex_errors` | one row per source and error code, with the last request and response (first 2 KB) and a count |

`bullion_forex_latest` (view) gives the latest rate per item; `bullion_forex_log_error` records an error. The v2 tables are kept as `deprecated_bullion_forex_rates` and `deprecated_bullion_forex_errors`.

## Calls

| Call | Returns | Used by |
| --- | --- | --- |
| `GET /functions/v1/bullion-forex` | latest rates (format v1) and error codes | app, widget, watch |
| `GET …?item=gold&range=weekly` | one trend view: points, high, low (range: daily, weekly, monthly, yearly) | app 1.0.9+ |
| `GET …?days=N` | one row per date with all six values (1–2200 days) | app 1.0.6–1.0.8 |

## Deploy

```powershell
$env:SUPABASE_ACCESS_TOKEN = '<token>'
npx supabase functions deploy bullion-forex --project-ref <project-ref> --no-verify-jwt --use-api
```

Schema changes go in a new dated file under `supabase/migrations/`; `supabase/schema.sql` is the resulting schema.
