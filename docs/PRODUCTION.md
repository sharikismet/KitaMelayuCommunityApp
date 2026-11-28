# Production launch checklist

Brand: Kita Melayu — Uniting all Sri Lankan Malays.
Preserve the existing black, charcoal and champagne-gold design.

## This branch is NOT production-ready

The demo build uses fake accounts and synthetic records. Do not enter real names,
photos, family records or matrimonial data. No live Supabase project has been
connected. The staging safety migration intentionally disables several client
capabilities; it is not a replacement for final authorization design.

## Phase 1: backend
- Create a separate Supabase staging project; never test against live member data.
- Configure email confirmation, custom SMTP, rate limits and password recovery.
- Add the public project URL and publishable key to environment configuration.
  Never put a service-role key, database password or Android signing key in Git.
- Replace auth.ts and api.ts with actual Supabase SDK calls; restore sessions
  asynchronously, verify email server-side, and implement account deletion.
- Apply migrations to staging only; validate the migration with real JWTs.
- Design safe public projections and narrow server-authorized RPCs for every
  temporarily locked capability. Do not just restore the old broad grants.
- Test access as anonymous, two unrelated users, a blocked user, a moderator
  and an administrator. Test cross-user writes as well as reads.

## Phase 2: community
- Janazah submit/approve/correct/cancel, separate private family contact, opt-in
  location-based notifications; no fake announcements in real builds.
- Events and association verification, RSVP and organizer-only check-in.
- Moderation queue, audit trail, reporting and blocking.

## Phase 3: matrimony
- Adult verification and explicit participation; two-way preference filters.
- Minimum questionnaire coverage; do not display a confident match with sparse data.
- Recipient-only acceptance; private photo storage and mutually accepted chat.
- Test revocation, blocked users, account deletion and profile visibility.

## Phase 4: ancestry
- Private trees, explicit source citations, confirmed relationships and consent.
- Verify same-tree integrity, prevent parent cycles and protect living relatives.
- Require both tree owners to approve cross-tree links; never infer ancestry
  from a surname alone.

## Phase 5: Android beta and release
- The Android demo workflow generates a debug APK for synthetic-data testing.
- Review Actions logs; install and smoke-test on physical Android devices.
- Commit a locked native project and dependencies before release; the demo
  workflow installs pinned Capacitor packages at build time.
- Configure FCM, app links, permissions, signing, versioning and crash reporting.
- Test accessibility, offline/error states, account deletion and privacy controls.
- Publish a privacy policy, terms and support contact; review applicable Sri
  Lankan privacy requirements and current Google Play policies.
- Create a signed AAB and complete closed testing and store declarations.
- Never ship the demo flag or enable real data until all security gates pass.
