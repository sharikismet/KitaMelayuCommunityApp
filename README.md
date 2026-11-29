# Kita Melayu

*Uniting all Sri Lankan Malays.* This is a mobile-first community app built with React, TypeScript, Tailwind CSS v4 and React Router.

## Status

Authentication, sessions, profiles, profile photos, privacy settings, roles, account deletion, **Kita Janazah**, **Kita Events**, **Organisations & Associations** and in-app notifications run on **Supabase**. The community feed, businesses, heritage, matrimony and messages still show **labelled demonstration content** until their modules are built.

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

1. **Apply the migrations.** In Supabase Dashboard → SQL Editor, run each file in `supabase/migrations` once, in numeric order: `0001_foundation.sql`, `0002_auth_profiles_storage.sql`, `0003_janazah.sql`, `0004_events_associations.sql`, then `0005_organisation_governance.sql`. You can also use `supabase db push`. Never edit a migration that has already been applied; add a new numbered file instead.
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

### Events & organisations (governance model, migration 0005)

Platform governance is separate from organisation governance.

- **Platform administrators** verify an organisation **once** with `verify_association()`. They can later suspend, reinstate or revoke verification, always with a note and an audit entry. Moderators and admins do **not** approve individual events. Staff can feature an event or remove it for safety reasons through `platform_remove_event()`, which needs a reason and is audited.
- **One owner per organisation.** `associations.owner_id` is the single authoritative owner, enforced by a unique index. `founder_id` records who registered the organisation and is attribution only. Ownership changes only through `offer_ownership_transfer()` and `accept_ownership_transfer()`. The offer expires after 14 days, the recipient must accept, the transfer is atomic, and the previous owner becomes President.
- **Organisation statuses:** `pending` (awaiting verification), `approved` (verified), `cancelled` (shown as **Suspended**) and `rejected` (not verified). While an organisation is suspended or revoked, its events are hidden from the public and new registrations, publishing and media uploads are blocked. Existing registrants keep access to their event and ticket and are notified.
- **Event lifecycle:** events are saved as drafts (`status = 'pending'`), which only the organisation's officers can see. An officer publishes a draft with `publish_event()`, cancels a published event with `cancel_event()`, and deletes a draft with `delete_event_draft()`. Publishing notifies followers and members.

| Capability | Owner | President | Event organiser | Secretary / Treasurer / Committee | Member | Platform admin | Moderator |
|---|---|---|---|---|---|---|---|
| Approve or decline membership requests | Yes | | | | | | |
| Assign roles and committee positions, remove members | Yes | | | | | | |
| Edit organisation profile, logo and cover | Yes | | | | | | |
| Post announcements | Yes | | | | | | |
| Transfer ownership | Yes (offer) | | | | Accept if offered | | |
| Create drafts, publish, edit, cancel events | Yes | Yes | Yes | | | | |
| Registrations, capacity, attendees, check-in | Yes | Yes | Yes | | | | |
| Event and organisation galleries | Yes | Yes | Yes | | | | |
| Consent to appear on the public committee list | Yes | Yes | Yes | Yes | | | |
| Register for events | Yes | Yes | Yes | Yes | Yes | | |
| Verify, suspend, reinstate or revoke organisations | | | | | | Yes | |
| Feature events, remove an event for safety | | | | | | Yes | Yes |

Nobody can assign the Owner role through the role workflow or change their own role. The owner cannot leave or be removed while they own the organisation. The displayed committee role is always the officially assigned one. Self-chosen public titles have been removed.

- **Registration and tickets:**
  - `register_for_event()` locks the event row, enforces capacity and requires a verified organisation. When the event is full, people join a waiting list.
  - Cancelling a registration, deleting an account or **raising capacity** promotes people from the waiting list in order (`promote_waitlist()`). The registration counters are kept consistent by triggers.
  - Tickets are random 16-character codes (80 bits). The QR code contains only `KITA-TICKET:<code>`.
- **Check-in:** handled by `check_in_ticket()` and `set_attendee_check_in()`. Only the event's officers can use them. They can't check themselves in, and a ticket can't be used twice.
- **Reminders:** `send_event_reminders()` sends a reminder about 24 hours before each event. Reminders are tracked per attendee with `event_rsvps.reminder_sent_at`, so late registrants still get one and nobody gets duplicates. Moving the start time resets them. If **pg_cron** is enabled, the job is scheduled every 15 minutes. If not, signed-in clients trigger it (at most every 15 minutes per device). To schedule it later, enable pg_cron and run:
  `select cron.schedule('kita-event-reminders', '*/15 * * * *', 'select public.send_event_reminders()');`

### Database tests

`pnpm test:db` runs every migration in an in-process PostgreSQL (PGlite) with stubbed `auth` and `storage` schemas. It then checks RLS, role escalation, storage isolation, guest access, account deletion and organisation governance. The governance suite seeds data under 0004 and then applies 0005, which exercises the upgrade path.

## Android (Capacitor)

```
pnpm add @capacitor/core @capacitor/android && pnpm add -D @capacitor/cli
pnpm build && npx cap add android && npx cap sync android
```

`capacitor.config.json` and `public/manifest.webmanifest` are already in place.
