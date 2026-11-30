# Isolated deployment experiment

This branch starts from Figma Make's Phase 4 source. Keep it separate from main.
Do not merge this experiment or push its configuration into Figma Make.

The GitHub Actions workflow checks types and runs the existing local database
tests, then produces a static web artifact and attempts a debug Android APK.
It does not apply migrations or contact the live Supabase project.

Without staging configuration, the application deliberately points to an
unreachable .invalid hostname. Guest navigation can be inspected, but live
authentication and data-dependent features will not work.

For functional tests, provision a separate Supabase project, apply migrations
0001 through 0006 only to that project, and configure email redirects for the
test host. In GitHub Settings > Secrets and variables > Actions > Variables,
set KITA_STAGING_SUPABASE_URL and KITA_STAGING_SUPABASE_PUBLIC_KEY to that
project's URL and public publishable or anon key. Never use a secret/service-role
key. The client rejects the existing live project origin. Use synthetic records.

To inspect the web artifact locally, extract it to a folder and serve that
folder over HTTP (for example, python -m http.server 8000). Open
http://localhost:8000. For an optional hosted preview, upload the extracted
static files to a separate static-hosting project (not your production site).
The workflow itself does not publish a public site.

The APK uses the separate application ID lk.kitamelayu.app.test.
It is debug-signed, not intended for public release. Android auth deep links
and push notifications are not configured.

A defensive change makes the scroll effect in the message thread explicitly
return undefined; this is not a verified diagnosis of the reported crash.
Mandatory profile approval and migration 0007 are intentionally not included:
continue Phase 4.1 in Figma Make when credits reset. Do not apply experimental
database changes to the existing Supabase project.
