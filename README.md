# Kita Melayu

*Uniting all Sri Lankan Malays.* This is a mobile-first community app built with React, TypeScript, Tailwind CSS v4 and React Router.

## Status

Authentication, sessions, profiles, profile photos, privacy settings, roles, account deletion, **Kita Janazah**, **Kita Events**, **Organisations & Associations** and in-app notifications run on **Supabase**. **Kita Matrimony** (Phase 4) and its private messaging also run on Supabase, with no demonstration profiles. The community feed, businesses and heritage still show **labelled demonstration content** until their modules are built.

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

1. **Apply the migrations.** In Supabase Dashboard → SQL Editor, run each file in `supabase/migrations` once, in numeric order: `0001_foundation.sql`, `0002_auth_profiles_storage.sql`, `0003_janazah.sql`, `0004_events_associations.sql`, `0005_organisation_governance.sql`, `0006_matrimony.sql`, then `0007_matrimony_approval.sql`. You can also use `supabase db push`. Never edit a migration that has already been applied; add a new numbered file instead.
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

### Kita Matrimony (migration 0006)

- **Separate and opt-in.** `matrimony_profiles` is private and separate from community profiles.
  - `matrimony_start()` requires explicit consent and checks on the server that the member is 18 or over.
  - Profiles start as `draft`. They become `active` only after the member reviews them (`matrimony_activate()`), and stay hidden until the member turns on visibility.
  - Members can pause, resume or delete their matrimonial profile without affecting their account, organisations or events.
- **No direct access to other members' data.** Other members' rows can't be selected. Discovery, profile views, interests, introductions, messages, photographs and family access all go through `SECURITY DEFINER` functions that return only authorised summaries. These summaries never include date of birth, contact details, documents or unshared answers.
- **Matching** (`matrimony_discover`) works in this order:
  1. It applies mutual eligibility: both members active, visible, consented, not suspended and not blocked; two-way gender preference; and every *essential* requirement met in both directions.
  2. It then ranks results by a transparent weighted score: marriage goals 30%, faith and values 25%, family 20%, lifestyle 15%, interests 10%.
  - A score is shown only when at least 30% of questions are shared, including a marriage-goal question, across at least three categories. Otherwise the result is labelled as insufficient.
  - Results are paginated (24 per page, up to 240) and rate limited.
  - The rules live in `src/lib/compatibility.ts` and are mirrored by `public.matrimony_compat`. The tests prove the two implementations give the same results.
- **Interests and introductions.**
  - Only the recipient can accept or decline an interest.
  - Duplicate, reverse and self interests are rejected.
  - After a decline, the sender can't send again. After a withdrawal or an ended introduction, there is a 30-day cooling period and a limit of three attempts.
  - Accepting atomically creates the introduction and its private two-person conversation. Either member can end it at any time.
- **Messaging.**
  - Direct access to `conversations`, `conversation_members` and `messages` is revoked. Members use `matrimony_send_message` and `matrimony_messages` instead.
  - Realtime delivery uses `message_events`, which carries no content or sender. Read receipts show only when both members enable them.
  - Blocking, suspension and ending an introduction are enforced on the server.
- **Photographs** live in the private `matrimony-photos` bucket under `<public_id>/`. Another member can view them only when there is an active introduction and the owner has explicitly authorised that person. Signed URLs last 60 seconds.
- **Identity verification** is reviewed by moderators. Documents go in the private `matrimony-verification` bucket and only moderators can read them, and only while the request is pending. The file is deleted when a decision is recorded. Email confirmation is shown separately and is never treated as proof of identity or age.
- **Family representatives** need a real account with a confirmed email and must accept the invitation. They see only the categories the member chooses, and never messages, photographs or questionnaire answers. They can't act on the member's behalf.
- **Moderation** (`/matches/moderation`) is limited to platform moderators and admins. Organisation roles grant nothing. Moderators see only the report, the single reported message and a profile summary. Every action is audited.
- **Settings.** `user_settings.matrimony_visible`, `hide_photos`, `family_access` and `ancestor_check` are kept in sync from `matrimony_profiles` by a trigger, so the two can't contradict each other. `read_receipts` is still set in `user_settings`.
- **Kita Roots boundary.** `matrimony_ancestor_check()` always returns "unavailable" until Phase 5. It never infers relationships from surnames.
  Since migration 0008 the check uses the Kita Roots engine, after both members give specific consent.

### Kita Matrimony approval and verification (migration 0007)

- **Review lifecycle.** A profile moves through `draft` → `pending` (the member submits) → `approved`, `changes_requested` or `rejected`. Changes-requested and rejected profiles can be corrected and resubmitted.
  - Only platform moderators and admins can decide, through `matrimony_mod_review_profile`, and never on their own application.
  - Review status is kept separate from activation (`status`), visibility, identity verification and suspension.
  - Approval never activates a profile, makes it visible or verifies anyone.
- **Live matchmaking requires all of these:** approved, identity verified, adult age verified (`adult_verified_at`), activated by the member, visible, consented and not suspended. This is enforced in `matrimony_is_open`, `matrimony_me`, activation, discovery, interests, photographs and messaging.
- **Messaging** requires both members to be verified and approved. A member whose profile is re-reviewed after their own edits can keep messaging; if approval is revoked or verification invalidated, messaging stops. Conversation history stays readable.
- **Material changes.** Editing the name, gender, marital status, country, education, occupation, about text or intentions of an approved profile sends it back to `pending`. Changing the date of birth also clears identity and age verification. Questionnaire and preference edits don't require re-approval.
- **Verification.** Records are kept separately for email (which never counts as identity), identity, adult age and approval.
  - The default method is an **in-person check** of an original government ID by an authorised reviewer: `matrimony_request_in_person_verification`, then `matrimony_mod_decide_verification` or `matrimony_mod_record_in_person`. Nothing is uploaded and no ID numbers are recorded.
  - **Document uploads are disabled by default** (`matrimony_config.document_uploads`). An administrator can enable them with `matrimony_set_document_uploads`.
  - When a decision is recorded, any document is detached and queued in `matrimony_document_cleanup`. It is marked deleted only after the database confirms the storage object no longer exists. Failed deletions stay queued for retry in the moderation dashboard.
- **Existing profiles** (from 0006) were moved to `pending`, deactivated and hidden. No data was deleted. Genuine Phase 4 document verifications were preserved as identity and adult verification, and every affected member was notified.
- **Restrictions** (for example, deleting a profile while suspended) can only be lifted by a moderator with a note, using `matrimony_mod_lift_restriction`. This is audited.
- **Privacy.** Compatibility explanations name topics only from sections the other member chose to share; otherwise only category scores are shown. Preference changes are limited to 12 per day and discovery to 60 pages per hour (30 when filtered).
- **Known blocker.** Automatic server-side deletion needs a Supabase Edge Function using the service role, which can't be deployed from Figma Make. Until it exists, keep document uploads off and use in-person verification.

### Kita Roots (migration 0008)

Apply `supabase/migrations/0008_genealogy.sql` in the SQL Editor after 0001–0007. It creates the private `genealogy-archive` bucket and its storage policies.

- **Access.** All genealogy tables are reached only through `SECURITY DEFINER` functions. Trees are always private. Collaborators are editors or viewers, and the owner can grant export rights.
- **Living people.** By default only basic details are shown. Living people and minors are never discoverable, and they connect across trees only through a claim that the person accepts.
- **Integrity.** Triggers, run under an advisory lock, reject cross-tree relationships, self-relationships, duplicates, more than two biological parents and ancestry cycles. This includes cycles formed through identity links and shared accounts. Every edit is versioned and revisioned.
- **Network.** Trees join the network only when their owner opts in. Cross-tree links are confirmed by both owners and can be revoked. A revoked link invalidates any cached comparisons.
- **Relationship engine.** The engine walks at most 10 generations. A result that is blocked, conflicting or truncated is reported as insufficient information, never as unrelated. Records in intermediate trees are masked.
- **Comparisons.** "How are we related?" and the matrimony ancestor check both require consent from both members.
- **Archive files.** The client deletes files through the Storage API. The server confirms each deletion, and failed deletions stay in `genealogy_file_cleanup` for retry. Signed URLs last 60 seconds.
- **Moderators.** Grant the role with `select set_user_role('<user id>','moderator',true);`.

### Kita Community (migration 0009)

Apply `supabase/migrations/0009_community_social.sql` after 0008. It upgrades the foundation social and conversation tables without replacing existing records and creates the private `community-media` bucket.

- **Feed.** Posts, photographs, comments/replies, reactions, saves and internal shares use server-enforced member, connection or group audiences.
- **Groups.** Member-led groups are separate from organisations, Kita Roots and Matrimony. Open, private and invitation-only groups support owner, administrator, moderator and member roles.
- **Connections.** Discovery honours community-profile visibility and the separate connection-discovery preference. Requests require acceptance; removal and blocking are enforced by the backend.
- **Messaging.** Community direct and group conversations have explicit conversation types. Non-connections get a single message request until the recipient accepts. Group chat access follows active group membership. Matrimony functions continue to accept only `matrimony` conversations.
- **Moderation.** Community reports store a snapshot of the single reported item and minimal context. Moderators cannot browse private messages or group feeds.
- **Media cleanup.** The browser deletes private files through the Storage API and then confirms the queued cleanup row. Interrupted deletion can leave an orphan for retry because no service-role Edge Function is deployed. Signed URLs last 60 seconds.
- **Realtime.** Delivery uses the existing recipient-only `message_events` signal table; message content is fetched through authorised RPCs. Native push notifications are not included.

### Database tests

`pnpm test:db` runs every migration in an in-process PostgreSQL (PGlite) with stubbed `auth` and `storage` schemas. It then checks RLS, role escalation, storage isolation, guest access, account deletion, organisation governance and Kita Matrimony (`matrimony.test.mjs`, which imports `src/lib/compatibility.ts` to verify scoring parity) and the approval workflow (`matrimony_approval.test.mjs`, which seeds data under 0006 and then applies 0007). Kita Roots is covered by `genealogy.test.mjs`, and `genealogy_migration.test.mjs` seeds Phase 1 data under 0007 and then applies 0008. `community.test.mjs` checks feed audiences, group boundaries, connection consent, message requests, blocking and report isolation. `community_migration.test.mjs` seeds earlier social rows under 0008 and proves they survive the 0009 upgrade. Frontend runtime tests use `pnpm test:ui` (Vitest with jsdom), including a reproduction of the Phase 4 messaging crash and the Kita Roots screens. The governance suite seeds data under 0004 and then applies 0005, which exercises the upgrade path.

## Android (Capacitor)

```
pnpm add @capacitor/core @capacitor/android && pnpm add -D @capacitor/cli
pnpm build && npx cap add android && npx cap sync android
```

`capacitor.config.json` and `public/manifest.webmanifest` are already in place.
# Phase 7 — Central Administration Centre

Phase 7 adds a role-aware Administration Centre at `#/admin` without replacing the specialist moderation workflows introduced in earlier phases.

## Database migration

Apply `supabase/migrations/0010_admin_dashboard.sql` once, after migrations `0001` through `0009`. The migration adds the module registry, allowlisted platform settings, announcements, account restrictions, staff/admin RPCs, immutable audit access and backend write guards. Do not edit or re-run earlier migrations.

The app uses the existing anonymous Supabase client only. The migration must be applied manually through the connected Supabase project's SQL editor or the established migration deployment process; no service-role credential is shipped to the browser.

## Permissions and privacy

- Verified representatives, moderators and administrators can open aggregate overview and authorised moderation queues.
- Member search, role changes, account restrictions, announcements, modules, settings, audit history and health diagnostics are administrator-only.
- Central moderation links to existing specialist screens and does not expose private messages, matrimonial answers/photos/documents, genealogy person records, secrets or credentials.
- Suspensions and module maintenance are enforced by database write triggers. Privacy controls, recovery, safety reports and account deletion remain available.
- Future modules are registry placeholders and cannot be enabled until explicitly marked as implemented.
- Matrimony identity-document uploads remain disabled until reliable server-side deletion exists.

## Operational limitations

Scheduled announcements become visible when due, but persistent inbox delivery requires an administrator to use **Publish due announcements**; no `pg_cron` installation is assumed. Native push and a service-role media cleanup worker are not included. Authentication providers, credentials, storage, email, realtime publication and infrastructure settings remain Supabase Dashboard operations.

# Phase 8 — Additional Community Services

Apply `supabase/migrations/0011_community_services.sql` once, after `0010_admin_dashboard.sql`. Do not modify or rerun migrations `0001`–`0010`.

The migration adds a shared, module-aware approved-content platform for businesses, jobs, public heritage, Sri Lankan Malay language learning, recipes, sports, mosques and community assistance. It includes owner management, saves, claims, reports/corrections, media, approvals, campaign updates, sports registrations, language progress, deterministic Sahabat retrieval, account-deletion media cleanup and Administration Centre statistics/moderation.

Module-specific safeguards include:

- Verified badges are assigned only by a successful moderation or claim review.
- Jobs require an approved business owner, authorised organisation publisher or platform staff member and use external application links only.
- Heritage contributions are labelled as documented evidence, oral history or personal recollection and never import private Kita Roots data.
- Sri Lankan Malay contributions require attribution and are not pre-populated with fabricated language content.
- Sports management requires an authorised approved-organisation organiser.
- Prayer schedules cannot be submitted without an identified source or calculation method.
- Fundraising requires moderator/admin approval and uses verified external instructions; Kita Melayu never processes or holds funds.
- Sahabat searches approved public service, event and organisation records only. It is deterministic community knowledge search, not generative AI.

The historical Phase 7 database suite remains pinned to migration `0010`; Phase 8 behavior and registry changes are tested separately by `supabase/tests/services.test.mjs`.
