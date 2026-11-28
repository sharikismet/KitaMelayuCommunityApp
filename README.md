# Kita Melayu

*Uniting all Sri Lankan Malays.* This is a mobile-first community app built with React, TypeScript, Tailwind CSS v4 and React Router.

## Status

Authentication, sessions, profiles, profile photos, privacy settings, roles and account deletion run on **Supabase**. Community feeds, matrimony introductions and messages still show **labelled demonstration content** until their modules are connected.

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

## Supabase setup (one-time)

The browser client (`src/lib/supabase.ts`) uses only the public anon key from `utils/supabase/info.tsx`. Every rule is enforced in Postgres through RLS, triggers and `SECURITY DEFINER` functions. No service-role key is used in the frontend.

1. **Apply the migrations.** In Supabase Dashboard → SQL Editor, run `supabase/migrations/0001_foundation.sql` and then `0002_auth_profiles_storage.sql`, in that order. You can also use `supabase db push`.
2. **Set the auth URLs.** In Authentication → URL Configuration, set the Site URL to your published app URL. Add the published URL and the Make preview URL to Redirect URLs. Email confirmation and password-reset links return to these URLs.
3. **Optional: 6-digit codes.** By default, confirmation emails contain a link. To also allow codes, edit Authentication → Email Templates → "Confirm signup" and include `{{ .Token }}`.
4. **Grant the first administrator.** Run this in the SQL editor:
   `insert into public.user_roles (user_id, role) select id, 'admin' from auth.users where email = 'you@example.com';`
   After that, admins manage roles through `select set_user_role('<user-id>', 'moderator', true);`. Every change is written to `audit_logs`.
5. **Production email.** The built-in mailer is heavily rate-limited. Configure custom SMTP under Authentication → Emails before launch.

### Database tests

`pnpm test:db` runs both migrations in an in-process PostgreSQL (PGlite) with stubbed `auth` and `storage` schemas. It then checks RLS, role escalation, storage isolation, guest access and account deletion.

## Android (Capacitor)

```
pnpm add @capacitor/core @capacitor/android && pnpm add -D @capacitor/cli
pnpm build && npx cap add android && npx cap sync android
```

`capacitor.config.json` and `public/manifest.webmanifest` are already in place.
