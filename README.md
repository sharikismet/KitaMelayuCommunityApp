# Kita Melayu

*Uniting all Sri Lankan Malays.* This is a mobile-first community app built with React, TypeScript, Tailwind CSS v4 and React Router.

## Status

This build runs on **synthetic demonstration data**, and the UI labels it as demo content. Authentication uses a local demo service, so any email works with a password of 8 or more characters. Any 6 digits will pass email verification.

## Structure

```
src/
  app/          App, router (hash routing for Capacitor), global state, session guards
  components/   brand (logo, songket), layout (shell, headers), ui (design-system primitives)
  screens/      splash, onboarding, auth, home, explore, matches, messages, profile
  services/     auth.ts and api.ts. These are the only places that touch data.
  lib/          compatibility scoring (deterministic, weighted), helpers
  i18n/         locale dictionaries (en, slm, ms, si, ta). Missing keys fall back to English.
  data/         demo data and the module registry
supabase/migrations/   schema, indexes and Row Level Security policies
```

Design tokens such as colours, fonts, radii, shadows and motion are defined in `src/index.css`. Dark mode is the default. Setting `data-theme="light"` on `<html>` turns on the ivory theme.

## Connecting Supabase

1. Run `supabase db push` to apply `supabase/migrations`.
2. Copy `.env.example` to `.env` and fill in the **public** URL and anon key. Never ship the service-role key.
3. Replace the demo implementations in `src/services/auth.ts` and `src/services/api.ts` with `supabase-js` calls. Screens will not need to change.

## Android (Capacitor)

```
pnpm add @capacitor/core @capacitor/android && pnpm add -D @capacitor/cli
pnpm build && npx cap add android && npx cap sync android
```

`capacitor.config.json` and `public/manifest.webmanifest` are already in place.

## Production readiness

See [the production launch checklist](docs/PRODUCTION.md). Member demo login is enabled only in Vite development or when `VITE_ENABLE_DEMO=true` is set explicitly. The Android demo workflow creates a debug APK for testing only. The staging safety migration intentionally locks unsafe data paths until real APIs and authorization tests exist.
