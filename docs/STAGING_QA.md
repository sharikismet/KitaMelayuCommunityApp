# Staging verification plan — owner approval required

Status: prepared, no hosted staging project created or connected. Do not use the live project, production keys, exports or member data. The repository defaults offline; see BACKEND_ENVIRONMENTS.md. Prefer disposable local Supabase first if Docker and CLI are available. Read AGENTS.md before any command. Verify CLI/tool versions and target; never link the CLI to production.

## Create an isolated test environment
1. Owner explicitly approves a new test project (or disposable local instance). Check current plan project limits and pricing before creating anything. Do not clone production.
2. Use a distinctive project name (Kita Melayu Staging). Verify the project URL differs from the known live project; use the local/staging configuration from .env.example. Only use its publishable/anon key in the browser. Keep secrets server-only; never paste them into chat or Git.
3. Inspect the exact production-qa commit and migration sequence. On an empty, verified staging target only, apply migrations 0001–0028 in order once; verify each before advancing. For upgrade testing, use a separate disposable database with synthetic records on 0001–0011, then apply 0012–0028. No production actions. Do not assume all Supabase extensions/roles match the PGlite harness. Stop at an unexpected error and record it.
4. Configure staging Auth allowed redirect URLs for the exact test origin; use controlled test email inboxes and the configured OTP length (UI expects six digits; confirm against actual settings). Never allow arbitrary origins. Check noindex and environment-scoped auth storage.
5. Do not enable the destructive media worker or identity uploads. No production credentials, external scheduled work, public staging listings or real member data.

## Functional and adversarial smoke matrix
| Area | Test with fictional data | Expected |
|---|---|---|
| Auth | signup, verification, resend, reset, login/logout, account A/B switch | correct sessions and recovery; no stale profile/roles/media |
| Guest | browse approved public events, Janazah, mosque maps | no private contacts or members-only content |
| Roles | member, reviewer, moderator, admin, suspended account | scoped permission; no self-approval or last-admin loss |
| Janazah | approved notice, private family contact, correction | no guest contact disclosure; explicit sharing |
| Events | verified organisation publishes, RSVP, waitlist, ticket, suspension | authorisation and capacity enforced |
| Matrimony | approved adult fixtures, custom hobbies, save/back, intro/photo sharing and withdrawal | structured scores unchanged; private text retained; denied unauthorized reads |
| Roots | private trees, relatives, shared grandparent, restricted/opt-out bridge | correct uncertainty and privacy; no unsupported half labels |
| Community | connection/request/reject/block, group removal, attachments, realtime | no unauthorized data or cross-account events |
| Services | listing, independent review, expired job, Sahabat visibility, map links | approved eligible content only; external Maps app handoff |
| Storage | synthetic upload/delete, MIME/size, expired signed URL, queue dry run | no public private media, correct permissions; no destructive worker execution |

Run deny-path requests through the actual Auth/REST/Storage interfaces as different test accounts. Test simultaneous last-admin operations and event registrations with real PostgreSQL transactions. For each scenario record date, commit, target (redacted), role, expected, observed, pass/fail and non-sensitive evidence. Never record tokens or signed URLs.

## Browser and device matrix
Widths 320, 360, 390, 430, 768 and desktop; dark/light; keyboard-only, screen reader, text zoom, reduced motion, slow/offline, back navigation, sheets, questionnaire save and internal navigation. Verify deep links to lazy-loaded routes, module loading/error recovery, embedded OpenStreetMap, public discovery and coordinate picker, real WebP encoder and image preview. Measure total startup request bytes (including shared chunks, CSS/fonts), not only entry asset. Real Android device and Capacitor are separate Phase 10 tasks.

## Exit criteria
Real staging tests and actual Storage/Realtime verification are not replaced by passing PGlite/jsdom tests. Document all failures; keep release blocked until resolved or owner-approved. Do not apply migrations 0012–0028 to live, enable destructive cleanup, merge main or deploy publicly. A staging setup and later release each require separate authorization.
