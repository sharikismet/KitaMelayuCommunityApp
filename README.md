# Kita Melayu

*Uniting all Sri Lankan Malays.* This is a mobile-first community app built with React, TypeScript, Tailwind CSS v4 and React Router.

## Status

Authentication, sessions, profiles, profile photos, privacy settings, roles, account deletion, **Kita Janazah**, **Kita Events**, **Community Associations** and in-app notifications run on **Supabase**. The community feed, businesses, heritage, matrimony and messages still show **labelled demonstration content** until their modules are built.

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

1. **Apply the migrations.** In Supabase Dashboard → SQL Editor, run each file in `supabase/migrations` once, in numeric order: `0001_foundation.sql`, `0002_auth_profiles_storage.sql`, `0003_janazah.sql`, then `0004_events_associations.sql`. You can also use `supabase db push`. Never edit a migration that has already been applied; add a new numbered file instead.
2. **Set the auth URLs.** In Authentication → URL Configuration, set the Site URL to your published app URL. Add the published URL and the Make preview URL to Redirect URLs. Email confirmation and password-reset links return to these URLs.
3. **Optional: 6-digit codes.** By default, confirmation emails contain a link. To also allow codes, edit Authentication → Email Templates → "Confirm signup" and include `{{ .Token }}`.
4. **Grant the first administrator.** Run this in the SQL editor:
   `insert into public.user_roles (user_id, role) select id, 'admin' from auth.users where email = 'you@example.com';`
   After that, admins manage roles through `select set_user_role('<user-id>', 'moderator', true);`. Every change is written to `audit_logs`.
5. **Production email.** The built-in mailer is heavily rate-limited. Configure custom SMTP under Authentication → Emails before launch.

### Kita Janazah workflow

- **Submitting:** members submit announcements, which stay `pending` and are visible only to the submitter and reviewers. Reviewers are verified representatives, moderators and admins.
- **Reviewing:** reviewers approve, reject or request changes through `review_janazah()`. Self-review is blocked in the database. Every decision notifies the submitter and is recorded in `janazah_revisions` and `audit_logs`.
- **Correcting and cancelling published notices:** these go through `request_janazah_correction()` and `cancel_janazah()`. A submitter's request is queued for a reviewer. A reviewer's change to someone else's notice applies immediately and is audited.
- **Family contacts:** stored in `janazah_contacts` and never readable by guests. Photographs are stored in the private `janazah-photos` bucket and become downloadable only after a reviewer approves them.
- **Alerts:** members choose districts. Publishing an announcement creates in-app notifications for subscribers, delivered live through Supabase Realtime.

### Events & associations

- **Registering an association:** any member can register one. It stays `pending` until a platform **admin** verifies it with `verify_association()`. Admins can't verify an association they belong to.
- **Association roles:** these live in `association_members` and apply to one association only. The roles are owner, president, secretary, committee, organizer and member.
  - Owners, presidents and secretaries manage membership and announcements.
  - Those three, plus organizers, create events and run check-in.
  - Only the owner can appoint senior officers, nobody can change their own role, and members choose whether to appear on the public committee list.
- **Publishing events:** events are submitted `pending`. Moderators or admins approve them with `review_event()`, but not for an association they organise. Followers are notified when an event is published.
- **Registration and tickets:**
  - `register_for_event()` locks the event row, which enforces capacity and prevents overbooking. When the event is full, people join a waiting list.
  - `cancel_event_registration()` promotes the next person on the waiting list.
  - Tickets are random 16-character codes (80 bits). The QR code contains only `KITA-TICKET:<code>`.
- **Check-in:** handled by `check_in_ticket()` and `set_attendee_check_in()`. Only that event's organisers can use them. They can't check themselves in, and a ticket can't be used twice.
- **Reminders:** `send_event_reminders()` sends a reminder 24 hours before each event, once per event. If **pg_cron** is enabled when 0004 runs, it's scheduled every 15 minutes. If not, signed-in clients trigger it (at most every 15 minutes per device). To schedule it later, enable pg_cron and run:
  `select cron.schedule('kita-event-reminders', '*/15 * * * *', 'select public.send_event_reminders()');`

### Database tests

`pnpm test:db` runs every migration in an in-process PostgreSQL (PGlite) with stubbed `auth` and `storage` schemas. It then checks RLS, role escalation, storage isolation, guest access and account deletion.

## Android (Capacitor)

```
pnpm add @capacitor/core @capacitor/android && pnpm add -D @capacitor/cli
pnpm build && npx cap add android && npx cap sync android
```

`capacitor.config.json` and `public/manifest.webmanifest` are already in place.
