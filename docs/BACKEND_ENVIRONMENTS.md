# Backend environment isolation

Default dev/build/test uses offline mode, with no generated Figma endpoint or key fallback, no persistent Auth session, no Auth callback exchange, and a rejecting fetch for offline backend calls. Offline UI does not imply live data. Original generated config is retained for Figma compatibility but no longer imported by the QA client.

Local: explicitly configure VITE_KITA_ENV=local, VITE_SUPABASE_URL as a loopback API origin, and VITE_SUPABASE_PUBLIC_KEY as that project's public key. Staging: use VITE_KITA_ENV=staging, an approved separate HTTPS Supabase project origin and its public key. Known live origin is rejected. No custom domains/proxies in staging. Keep live network blocked. Auth storage is scoped to environment and host including local port; old km.auth is not imported. Clear old browser site data when switching environments on shared devices.

Production config requires release build mode, VITE_KITA_ENV=production, exact known live origin, public key and VITE_KITA_RELEASE_APPROVAL=approved. This flag is an accident-prevention configuration gate, not authorization. Do not build with live settings or deploy without owner approval. Never put secret/service-role credentials in any VITE_ variable (even rejected values can be bundled). No production build or connection is approved here.

CI forces offline mode without rewriting source and checks dist for the generated live public key. Non-release builds are noindex. Tests exercise pure config parsing, not hosted Auth or Storage. No staging credentials are configured. Continue enforcing network allowlists, RLS and independent CLI/server target checks.
