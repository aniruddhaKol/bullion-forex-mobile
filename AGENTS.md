# Bullion Forex mobile app

Single source tree (since 1.0.9): `android/` (app and widget, `build.ps1`), `supabase/` (Edge Function, schema, dated migrations), `tools/`, `tests/`, `docs/`, `previews/latest/`. Work directly in this repository; each version is a git tag and a GitHub release, not a folder.

- **Versions:** bump `versionName` and `versionCode` in `android/AndroidManifest.xml` (patch 0–49, then the next minor). `android/build.ps1` writes `android/releases/v<version>/Bullion-Forex-v<version>.apk`. Release builds are never debuggable.
- **Releases:** keep the current release plus the four before it (GitHub releases and tags, and `android/releases/`). The repository tracks only the current APK (`git add -f`), removing the previous one.
- **Signing and machine settings** stay out of git: `android/signing/` (keystore and `signing.properties`) and `android/local.properties` (`sdk.dir`, `jdk.dir`). Always sign with the existing key so upgrades keep installed data and widgets.
- **Server:** the app, the widget and the Zepp watch app share the `bullion-forex` function. Its latest-rates response (format v1: `v`, `errors`, `rates.*.value/unit/date/session/source`) must stay compatible with the watch. Schema changes go in a new file under `supabase/migrations/`, then update `supabase/schema.sql`. See `docs/backend.md`.
- **Rates:** Indian rates only (IBJA for metals, ECB reference rates for forex); the international platinum estimate is a last-resort fallback.

For future application packaging use `app.adc.<applicationname>`; Bullion Forex's intended identifier is `app.adc.bullionforex`. Existing releases use `com.bullionforex.app`; migrating to the new identifier creates a separate installed application and must be handled explicitly in a requested release. Use the confirmed author name **Aniruddha DuttaChowdhury** consistently in supported metadata, documentation and release files; the developer handle/brand is **ADChowdhury**. Preserve exact spelling/capitalization and third-party attribution.
