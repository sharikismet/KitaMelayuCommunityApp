# Kita Melayu — QA progress ledger

Checkpoint date: 2026-12-07 (Asia/Colombo). Documentation handover only; baseline verified at application commit d7e9f35e13f39b91a9dcb9fe851bb0edf1c52512. Re-check current branch and run results before changing status.

## Protected source and environments
- Repository: https://github.com/sharikismet/KitaMelayuCommunityApp
- Original main: b6a860b7199829f94cf715385b5b9b4f76b7518b (verified unchanged at handover).
- QA baseline: production-qa at d7e9f35e13f39b91a9dcb9fe851bb0edf1c52512 before handover docs.
- Figma Make version 12 preserved. No live Supabase actions taken during QA. Owner reported 0001–0011 applied; not independently verified. 0012–0019 not authorised for live deployment. No claim that live schema is identical to repo.
- Existing deployment-test / production-foundation work is historical only; inspect if useful, do not merge automatically.
- This ledger is an evidence-based checkpoint, not a release certification. Update for each task; distinguish verified, implemented-unverified, partial, pending, blocked.

## Verified CI evidence
Latest successful run: https://github.com/sharikismet/KitaMelayuCommunityApp/actions/runs/47754035950 at d7e9f35e13f39b91a9dcb9fe851bb0edf1c52512, job 146413210167. Job logs independently read at handover. Frozen lockfile installation, isolated client replacement, typecheck, strict unused checks, database suite, UI suite, build all passed. Production dependency advisory scan reported "No known vulnerabilities found"; informational scan, not a security guarantee. Vite warning: some chunks >500 kB minified. Node 22 / pnpm 10.34.3. Tests use PGlite stubbed Auth/Storage schemas and jsdom/mock browser tests; no real Supabase/Auth/Storage/Realtime/device or Edge runtime verification. No signed-in production testing.

| Database suite | Passed | Failed |
|---|---:|---:|
| rls | 26 | 0 |
| janazah | 78 | 0 |
| events | 137 | 0 |
| governance | 130 | 0 |
| matrimony | 224 | 0 |
| matrimony-approval | 88 | 0 |
| genealogy | 245 | 0 |
| genealogy-migration | 21 | 0 |
| community | 60 | 0 |
| community-migration | 9 | 0 |
| admin | 45 | 0 |
| services | 46 | 0 |
| security-hardening | 44 | 0 |
| matrimony-security | 19 | 0 |
| media-cleanup | 12 | 0 |
| **Total** | **1184** | **0** |

Frontend: 63 passed, 7 files. Corrects earlier estimated 1186 database count. Do not treat count as frozen requirement; preserve coverage and explain changes. Original independent baseline: 1081 DB and 48 UI (run 46650809996, strict unused errors initially). QA fixes raised counts and corrected older expected audit/relationship contracts.

## Development history and commits
Original features Phase 1–8: migrations 0001–0011, described in PRODUCTION_ROADMAP.md. Main remained at Phase 8. Original migrations must remain unchanged.
| QA change | Commit | Evidence / scope |
|---|---|---|
| Isolated QA workflow | 2392a43 | .github/workflows/production-qa.yml |
| Strict unused parameter fixes, useAsync generation guards | 7acc9bf | Run 47750103503 passed, 3 additional frontend regression checks |
| 0012 restricted staff permissions, account hydration/media cache generation | b02a5da | Full latest CI green; dedicated auth-event tests still needed |
| 0013 final admin safeguards, audited role RPC, service media queue | 9413f59 | Older audit assertion updated later; real parallel PostgreSQL testing pending |
| 0014 Roots half-classification and restricted records | 82aadee | Run 47751342200 passed; broader privacy/accuracy and scale audit pending |
| 0015 Matrimony eligibility, photo/messaging restrictions, document read policy | e13c425 | Run 47751684591 passed; inference/family/consent tests pending |
| 0016 Community permissions | c6eb219 | Initial SQL delimiter failed run 47752236498, fixed in next commit |
| 0017 Service publishing/independent approval/links/expiry/Sahabat | a2076d7 | Run 47752525171 passed; includes repaired 0016 |
| 0018 Janazah contact defaults, check-in, ownership transfers | a6bfc6e | Run 47752997424 passed; district assignment unresolved |
| 0019 cleanup leases/worker/health | f9feae4 | Run 47753802688 passed; worker undeployed, dry-run, concurrency gap |
| Image optimization and UUID upload paths | d7e9f35 | Run 47754035950 passed; real encoder/device verification pending |

## Known findings and unresolved release blockers
| ID | State | Severity / next action |
|---|---|---|
| QA-001 session hydration race | Partial fix | P0 add auth race tests and review all account transitions |
| QA-002 restricted staff privileges | Isolated verified | P0 real RLS/role scope and expiry/restriction overlap |
| QA-003 legacy role workflow bypass | Isolated verified | P0 validate grants and audit in real DB; stale README |
| QA-004 signed URL lifetimes | Pending | P1 audit avatars/Janazah/event URLs (older 1h), services 300s, sensitive modules 60s; no promise of immediate revocation |
| QA-005 async stale responses | Isolated verified | P1 audit stale displayed data on dependency change, cache scope |
| QA-006 hardcoded live endpoint | Pending | P0 implement fail-closed separation BEFORE dev/browser runs |
| QA-007 cleanup incomplete | Partial | P0 0019 only explicit queues; check/delete race, orphan coverage, real Storage, worker auth/scheduler; no enablement |
| QA-008 harness limitations | Pending | P0 real local/staging integration and concurrency |
| QA-009 final admin lifecycle | Isolated verified | P0 concurrent admin operations and restrictions |
| QA-010 staff maintenance exceptions | Pending | P1 verify intended scope and privacy/safety availability |
| ROOTS-01 half/full and restricted links | Isolated verified | P0 complex ancestry, consent revocation/cache, large graphs |
| MATR-01 eligibility/media | Isolated verified | P0 family representative/score inference/race audit; identity upload disabled |
| COMM-01 message/attachment/consent | Isolated verified | P0 broader cross-module, blocking, group and realtime privacy |
| SERV-01 listing/search permissions | Isolated verified | P1 add direct Sahabat visibility tests; link validation, expiry and media upload audit |
| JAN-01 family contact default | Isolated verified | P0 review snapshots/photo consent and district scopes |
| JAN-02 representative district assignment | Open decision | Owner approval for explicit assignments; nationwide currently |
| EVT-01 tickets and transfer | Isolated verified | P0 check ownership/role races and actual check-in, suspension |
| MEDIA-01 worker race and missing coverage | Blocker | P0 no destructive worker enablement until resolved and approved |
| MEDIA-02 image utility | Isolated verified | P1 real image tests, metadata fallback, thumbnails, quotas, measured savings |
| PERF-01 bundle size | Pending | P1 route split/measure; build warning remains |
| DOC-01 stale README | Pending | P1 update feature/migration state, remove unsafe live instructions and old direct role grant guidance |
| RELEASE-01 actual live migration state | Unverified | Owner-run read-only checklist later, never query live as part of QA |

## Phase checkpoints
- Phase 9.1: initial module reviews and corrections implemented; not exhaustive. Next: environment separation, comprehensive regression and race/security audits.
- 9.2: pending real local/staging clean+upgrade and owner-run live verification checklist.
- 9.3: pending real Auth/OTP/session/recovery; previous reported 8-digit vs 6-digit mismatch needs verification.
- 9.4: pending full functional multi-module browser QA.
- 9.5: pending real multi-account RLS, Storage and Realtime.
- 9.6: partial Roots SQL tests, pending complex relationship/scale/staging.
- 9.7: pending real responsive/accessibility/device QA.
- 9.8: partial ordinary image optimization; no thumbnails/quotas/real measurements yet.
- 9.9: partial server worker code, dry-run only; no schedule, no real Storage integration, not all media covered.
- 9.10: pending performance optimization.
- 9.11: pending review-ready policy/terms/guidelines and owner/legal review.
- 9.12: pending backup/restore rehearsal.
- Phase 10: web hosting, staging/production release automation, Capacitor device packaging, FCM, closed beta and public launch pending. Existing capacitor.config.json is not evidence of a working production APK. Historical deployment-test branch reportedly produced debug APK/web artifact in earlier work; independently inspect if reusing, no merge.

## Owner decisions / external gates
1. Separate staging project/credentials if real local Supabase is insufficient; owner authorizes external staging and target.
2. Janazah district representative assignment model; explicit admin-assigned scope.
3. Storage quotas/retention and backup budget; hosting/domain/SMTP and FCM setup.
4. Legal/privacy/terms, support identity, moderation and release review.
5. Native signing, Play developer account and store release; all external actions require explicit approval.
6. Live migrations, production merge/deploy, cleanup enablement and identity uploads: separate explicit approval only. Keep all disabled/pending until evidence and backups.

## Immediate next task
Verify branch/CI, implement safe environment configuration and CI migration away from temporary hardcoded replacement; then reproduce session races with dedicated tests and complete the P0 privacy audit. Continue independent tasks autonomously, leave real infrastructure blockers in this ledger. Do not wait for user input on routine code changes.

## Append-only work log template
Date / task branch / commit or PR / scope:
- Finding and reproduction (path/line or test):
- Changes and migration numbers:
- Commands and exact results (including failures, environment, run links):
- Status: verified isolated / verified staging / implemented-unverified / pending / blocked:
- Safety check: main untouched, no live access, no secrets, worker disabled:
- Remaining risk / owner decision / next task:

## 2026-12-07 — Environment isolation (verification pending)
- Handover commit 348260c passed CI: https://github.com/sharikismet/KitaMelayuCommunityApp/actions/runs/47754895105. No Codex changes observed on production-qa before this batch.
- Offline default, explicit local/staging config, project-scoped Auth storage, release-mode gate and public-key checks. CI uses offline env and scans build for generated live key. Added 13 config regression tests. No staging/live access. Expected 76 UI tests, actual results pending. Next: session event race tests, offline browser smoke and staging approval.

## 2026-12-07 — Authentication and notifications regression batch (verification pending)
- Environment isolation commit f3e3446 passed typecheck and strict unused checks when inspected (run 47757684714 still in progress). Full results not yet verified.
- Added nine mocked AppProvider tests for startup/auth-event races, account hydration, stale roles and avatars, refresh, recovery, logout failures/completion and unmount. Changed late logout handling and recovery reset. Notification scope remounts on identity change; generation guards reject old refresh results, including out-of-order requests; one additional badge regression. Real Auth/Realtime and routing behavior still require staging/browser testing. Expected UI count 86 if preceding 13 config tests pass. No SQL changes. Next: check CI, resolve any failures, then route code splitting/performance measurements.

## 2026-12-07 — Owner-requested mosque maps and questionnaire UX (verification pending)
- Run 47758149194 at c15421f succeeded; run 47757684714 at f3e3446 succeeded. Source-only improvements requested by owner: Google Maps directory search and individual mosque location/directions, distinct map URL field; no API key, no device location collected. External Google results not verified by Kita Melayu.
- Questionnaire one question at a time, accessible choice cards, auto-advance single-choice, explicit next multi-choice, back/skip/finish, serialized patch saves and private custom notes. 0020 persists bounded custom text only for non-scale questions; canonical score, coverage and sharing unaffected. Custom text is not a scored answer; no inference. Pending database/UI tests and actual phone QA. Never deploy 0020 to live without approval. Unmount abandons unsaved pending batch rather than risk a previous account write; explicit finish waits for save; navigation away with unsaved changes remains a UX follow-up.

## 2026-12-07 — Mobile questionnaire follow-up (verification pending)
- Run 47760360240: 1190 DB tests passed (25 matrimony-security), build passed, 93/94 UI tests passed. TypeScript failed on unsupported exact role query options; strict check also found unused type. Fixed those and a genuine empty-flush race causing finish without saving. Added regression for immediate section jump + answer + finish. Finish drains pending patches, disables answer fields while saving; browser unload warning when unsaved. In-app navigation protection still pending. Enlarged preference cards, essential toggles, language options and corrected setup wording for mandatory verification and saving. No changes to score, preference enforcement or migrations. Expected 95 UI checks; latest verification pending. Main and live untouched.

## 2026-12-07 — Route loading and mobile form controls (verification pending)
- Previous questionnaire follow-up run 47761385594 was in progress when inspected. Baseline measurement from run 47760360240: single initial JS asset 1588.32 kB minified / 447.18 kB gzip; CSS 95.91 kB / 16.14 kB gzip. Route-level dynamic imports for 100 screen routes, preserving exact paths, props, guards and error boundaries; core shell shows navigation loading. Measure new entry and dependent chunks from next CI; no claimed performance improvement until measured. No new dependencies.
- Shared native radio choice cards in event category/admission/visibility and Roots person/relative status/relationship choices; preserve payloads and privacy controls. Event date/time fields stack at narrow widths, contact consent resets on edits, cover preview URLs revoked and stale fetch ignored. Added two focused radio control tests. Full wizard redesign and real phone QA remain pending. No SQL changes. Main and live untouched.

## 2026-12-07 — Verified route splitting and accessible navigation (new changes pending verification)
- Run 47761385594 succeeded (questionnaire follow-up). Run 47761790454 / job 146437706718 succeeded at ffdebd2: 1190 DB, 97 UI tests, typecheck, strict check, build and isolated-key scan. Main JS entry 256.36 kB / 77.69 kB gzip, down from 1588.32 / 447.18 kB (~82.6% gzip reduction in entry asset alone). Additional shared/feature chunks required; actual startup traffic/time not yet measured.
- Added shared sheet keyboard focus containment/restoration, topmost Escape handling, scroll lock, larger close/back controls, skip-to-main action, improved mobile tab labels and accurate offline notice. Three new mocked sheet checks. Expected 100 UI tests; latest verification pending. No claim of full accessibility compliance or device testing.
- Added docs/STAGING_QA.md: owner-approved separate target, synthetic-only migration/role/function/browser test matrix, no live connection or destructive worker enablement. No staging project created. No SQL changes. Next: verify CI and prepare local/staging execution, navigation smoke and remaining storage lifecycle/quotas.

## 2026-12-07 — Storage path retirement and optional namespace limits (verification pending)
- Accessibility run 47762513434 passed typecheck, strict check and 1190 database checks when inspected; UI/build pending. Original main unchanged.
- Added 0021_media_path_safeguards.sql: permanent tombstones on cleanup claim, application reference guards, restrictive authenticated Storage write policies, shared advisory lock and READ COMMITTED requirement. Preserve report text without reattaching retired evidence; expand worker community reference checks to event/association paths. Optional per-namespace object-count quotas are NULL by default; no owner-approved caps configured. Eleven additional regression checks expected; actual CI pending. No full byte quota or all-bucket orphan coverage; trusted writes, concurrent Storage and existing client deletion must still be tested/reviewed. Worker remains dry-run, no staging or live access. Do not apply 0021 to live.

## 2026-12-07 — Owner-approved beta quota configuration (verification pending)
- Run 47762513434 succeeded (accessibility); run 47763156602 all substantive checks passed when inspected (storage 0021). Added 0022_beta_storage_quotas.sql with requested caps 5/6/50/30/20/20/30/10. Service listing limit is per uploading member across modules; tree per tree, event/organisation per resource. Shared community bucket split into logical quota keys. Counts include abandoned and queued files; no deletion or exception beyond approved caps. Existing avatar replacement uploads before replacing/removing old file; if full, safe removal needed first. Added 26 isolated metadata checks for all limits, independence, permission preservation, freed slots and operator config. Latest CI pending; actual Storage concurrency, quota-aware UI, aggregate bytes and orphan coverage remain open. Main unchanged, live untouched, no worker enablement. See docs/BETA_STORAGE_QUOTAS.md.

## 2026-12-07 — Admin Centre storage management (verification pending)
- 0022 commit 6f174b8: CI 47764203588 in progress when inspected; both type checks passed. Added 0023_admin_storage_management.sql with admin-only aggregate managed-bucket metadata, known bytes/missing size counts, quota pressure, cleanup and retired path counts. Audited allowlisted quota changes require reason, confirmation, expected current value; no default changes, no document controls, matrimony max six. New lazy-loaded Storage screen under Admin Centre, role gate and errors. Added 14 DB checks, harness metadata column. Actual size/egress/billing not verified; no member-specific data, no deletion. Remaining: member scoped allowance, actual staging metadata/Storage tests, cleanup coverage. No live access or main changes.

## 2026-12-07 — Free-tier budget and personal allowances (verification pending)
- Owner confirmed Supabase Free. Run 47765416873 still in progress when inspected; typechecks passed. Added advisory 1 GB project planning warnings at 60/75/90/95%, not billing or hard caps. Added 0024 caller-only personal quota counts, account settings page, Matrimony photo slot display and refresh; six DB and two UI/helper checks. No quotas changed. Resource-specific member views and cleanup coverage pending. No live access, worker enablement, or paid resources. See docs/FREE_TIER_OPERATIONS.md.

## 2026-12-07 — Explicit detached display-media queue (verification pending)
- Admin storage run 47765416873 passed; free-tier run 47765963061 in progress at inspection (type checks passed). Added 0025 durable queues for removed avatars, event/organisation covers/logos/galleries, avatar path retirement guard, extended worker allowlist and reference checks; nine DB checks. Existing client deletion behavior unchanged; no broad orphan sweep, Janazah correction/revision retention unresolved, real Storage concurrency and account deletion order remain blockers. Worker disabled; no paid service or live access. Next: verify CI, handle Janazah retention and unregistered upload recovery separately.

## 2026-12-07 — Conservative Janazah/abandoned-upload safeguards (verification pending)
- Admin storage run 47765416873 passed. Free-tier and detached media runs were still in progress when inspected. Added 0026 explicit caller-owned unused avatar/Janazah queue RPC, reference checks including correction/revision history, Janazah reference/tombstone guards and restrictive direct-delete guard. Failed metadata writes queue best effort instead of blindly deleting bytes; historical Janazah replacements no longer directly removed. Ten DB checks added. No broad orphan sweep; network failures can prevent queue registration; retention/withdrawal policy and real concurrent Storage verification outstanding. Worker disabled, no live access or paid resources. Existing quotas unchanged.

## 2026-12-07 — Hosted staging Matrimony feedback
Owner reported staging migrations 0001–0026 applied, admin dashboard/member/health/storage loaded, avatar 7.5 KiB uploaded, two fictional profiles mutually accepted and exchanged messages. 0027 changes custom-answer scoring and adds Matrimony message removal, plus upload-first ID UI behind operator deletion-readiness gate. Tests pending. No live changes or actual identity uploads; server worker and real staging permission tests remain release blockers.

## 2026-12-07 — Embedded mosque map foundation
0027 run 47784853214 passed typechecks, DB regressions and build; one stale custom-answer exclusion frontend test failed (101/102). Updated assertion. 0028 adds approved mosque pins and optional staging-only Google SDK, manual search; no provider configured or enabled, no paid services or live changes. Actual SDK testing pending.

## 2026-12-07 — Owner selects OpenStreetMap
Replaced optional Google SDK with on-demand integrity-pinned Leaflet, OSM map tiles and explicit bounded Overpass discovery; map and location picker integrated into directory, detail and submission form. Separate gold Kita and blue OSM markers. No Google billing, no new migration beyond 0028, no live access. Added three helper and five DB tests. Actual provider, browser/mobile, capacity and privacy verification pending. See docs/MOSQUE_MAP_QA.md.

## 2026-12-07 — Google map preference and explicit venue locations
Prepared staging-only Google provider, preserved OSM fallback until key/billing approval. Shared venue picker requests high accuracy on click and requires confirmation. 0029 adds optional prayer and burial coordinates, existing moderation/RLS preserved. Seven DB regression checks added; real geolocation/provider testing and CI pending. No live DB or billing changes.

## 2026-12-07 — Owner retains OpenStreetMap
OpenStreetMap is the sole embedded provider. Removed unused Google Maps SDK component and configuration; retained shared GPS and manual venue picker, migration 0029, and existing external directions links. No new SQL migration or live database changes. CI and real browser/mobile verification pending.

## 2026-12-07 — Owner feedback: local map and complete Janazah cards
Latest OSM-only run 47824724452 succeeded before this change. Opening an unselected interactive map requests one-shot device location with notice and permission; separate location marker and manual recenter, existing venue pins take priority. Prayer picker can select named OSM/community mosques and copy available address tags only; unknown addresses and burial names remain manual. Downloaded cards and share text include transliteration and venue addresses; PNG height grows with content. No reverse-geocoding service, no schema change or live access. CI and real browser GPS, marker selection, download layout verification pending.

## 2026-12-07 — Shared public venue navigation
Owner requests consistent location selection and external navigation. Events and public community service listings reuse existing map URL fields with explicit coordinate URLs, mosque coordinates remain in existing fields, Janazah retains 0029 coordinate fields. Shared public venue viewer renders exact pins when available, offers Google Maps directions without SDK/billing and labels legacy records lacking a pin. District-only personal profiles and organisations are not treated as exact venues. No new migration, live changes, automatic external geocoding or background location. CI and device testing pending.

## 2026-12-07 — Shared venue map staging acceptance
GitHub Actions run 47833017401 passed at 0878114. Owner confirms all 29 migrations applied in staging and reports the latest location functionality works perfectly after local testing. This is owner-reported acceptance, not independent real-device or provider capacity verification. Remaining release gates include storage worker deletion-readiness, account deletion ordering, real Storage concurrency and broader staging security/release verification. Main and live database untouched.

## 2026-12-07 — Account deletion safety preflight (verification pending)
Inspection found browser deletion removed Storage bytes and prepared queues before the final database transaction. 0030 adds read-only Storage ownership blocking to existing final-admin/shared-resource checks and expected-user confirmation RPC. Client no longer deletes files first, and shows preflight status before confirmation. Ordinary accounts without owned Storage files retain transactional deletion. Accounts owning files are intentionally blocked until a reviewed safe cleanup/transfer workflow exists; this is an interim safeguard, not completed account deletion or erasure. Added six isolated tests with owner metadata stubs. Actual hosted Storage ownership, legacy/unowned files, upload concurrency, JWT expiry, deletion orchestration and retained shared/public records remain release blockers. No destructive worker enablement or live changes.

## 2026-12-07 — Storage readiness and explicit detached queue
0030 CI 47836268364 passed. Owner reports migration 0030 applied and screenshots demonstrate no blocker for one staging admin and a Storage ownership blocker for another. 0031 adds caller-only count inventory and explicit bounded queue request for owned detached avatar/Janazah files, no paths or arbitrary user ID, reference checks under existing media lock, idempotency, no direct file deletion. Worker preview aligns with current lease eligibility and worker isolates unexpected per-file failures. Nine regression checks added; CI pending. No worker deployed/enabled, no live access, no general automatic account deletion/ownership transfer. Referenced, shared, unsupported and unknown files require separate workflow and real staging verification.

## 2026-12-07 — Account avatar preparation and worker claim hygiene
0031 CI 47839133820 passed; owner screenshot shows owned=1, queued=0, detached=0, review=1 on staging. 0032 identifies a caller-owned active avatar, requires explicit confirmation to detach it transactionally using the existing durable queue trigger, and blocks direct authenticated removal of referenced avatars. Worker claims deduplicate paths; account screen shows positive readiness and rejects stale identity after deletion response. Ten additional isolated checks; CI pending. No bytes removed, no deployment, no worker enablement, no paid resources or live changes. Remaining: actual Storage API dry-run and synthetic cleanup tests, full ownership/retention/deletion lifecycle. See docs/MEDIA_CLEANUP_QA.md.

## 2026-12-07 — Scheduled community jobs (CI pending)
0032 latest CI still running at inspection. 0033 adds service-role-only run_due_community_jobs(), bounded due-announcement batches, transactional aggregate last-success diagnostics, shared idempotent publisher for manual/scheduled paths, null-action rejection and staff-only notification filtering by active account status. Existing event reminder behavior retained. New latest-schema regression suite (16 checks). No scheduler installed, no deployment, no live notifications, identity uploads and destructive cleanup remain disabled. Staging scheduling and real Realtime verification pending.

## 2026-12-07 — 0032/0033 CI remediation
Runs 47843185838 and 47843939493 failed TypeScript checks: Settings.tsx preflight could be null when both optional user IDs are undefined (TS18047). Latest run nevertheless passed 1329 isolated DB assertions, including all 16 scheduled-job tests, 112 UI tests and the build; key exclusion step skipped due to earlier failure. Explicit preflight null guard added without changing permissions or migrations. Full replacement CI pending. Owner has not applied 0032 or 0033; no live changes or scheduler/worker enablement.

## 2026-12-07 — Hosted staging cleanup evidence and scoped worker
Corrected CI run 47848411275 passed at a57c6c5. Owner applied 0032–0033 and showed active-avatar detection, successful detachment (owned=1, queued=1, review=0), manual scheduled job result busy=false/reminders=0/announcements=0 and health timestamp. Verified linked staging reference distinct from live. Owner deployed media-cleanup, dry-run HTTP 200 eligible=2, both avatar records, one absent and one present. Owner confirmed disposable image backup and rotated exposed invocation secret (do not record secret). Controlled worker run returned dryRun=false, claimed=2, confirmed=2, deferred=0; screenshot showed no deletion blockers. These are owner-reported hosted checks, not comprehensive byte-level, race, recovery or scheduler verification. Requested return to disabled mode; current secret value not independently verified. 0034 introduces bucket-scoped preview and claim, mandatory explicit scope for destructive Edge Function mode, and detached queue counts in admin health. Eight isolated checks; CI pending. No new worker deployment or scheduler configuration, no live access. Existing service-only global claim retained for compatibility; redeploy updated function in staging dry-run before further tests. Identity uploads remain disabled.

## 2026-12-07 — Consolidated release batch: Matrimony media safety
0034 CI 47864471207 passed; owner reports migration applied and scoped deployed worker returned HTTP 200 dryRun=true eligible=0 scope=avatars. 0035 removes browser folder deletion before Matrimony profile transaction; expected public ID check, registered-media queues retained, explicit owned detached photos/documents queued transactionally, ambiguous upload-registration failure queues only unreferenced owned media, restrictive authenticated referenced-media deletion guard. Ten latest-schema regression checks; CI pending. No real identity uploads, no live changes, no worker schedule. Unowned and late concurrent uploads, shared/public media retention, full account-deletion workflow, real Storage race tests and document retention remain release gates. Owner requests larger release batches; continue independent engineering and consolidate staging migrations/testing.

## 2026-12-07 — Account lifecycle and privacy cleanup hardening
0035 CI 47867551100 passed. 0036 serializes account deletion's ownership preflight with the managed-media authorization lock and checks auth.users existence under that lock before allowing managed Storage writes. Restricted members retain narrow caller-owned avatar/detached-upload preparation; ownership blockers still apply. Client avoids unconditional sign-out inside deletion service and ignores stale-account errors. Nine new isolated checks; CI pending. This is database-level defense, not proof of cross-service Storage atomicity or JWT-wide revocation. Real concurrent uploads and separate ordinary member deletion test pending. No live access, schedules or identity uploads enabled. Migrations 0035–0036 to be staged together after green CI.

## 2026-12-07 — Functional acceptance and mobile performance guard
0036 CI 47869968669 passed. Owner reports migrations 0035–0036 applied; ordinary member deletion redirected to login (subsequent no-login confirmation owner-reported, not independently inspected), scheduled announcement test reported done, and separate Matrimony profile deletion/community-account preservation explicitly passed. Exact scheduled notification counts and duplicate-delivery evidence not supplied. Latest successful build already uses lazy feature routes; largest emitted JS chunks index 262.02 kB raw/79.53 kB gzip, style 247.28/85.09, Supabase 220.69/57.45. These are per-file measurements, not initial transfer or device performance. Added explicit Colombo scheduling and edit round-trip, validation and busy state to announcement editor; five helper tests. Added CI per-JS-chunk budgets 350,000 raw/120,000 gzip bytes (provisional guard with headroom above observed baseline). No migration, no native build, no real-system schedule changes. CI pending; real device responsive testing and all previously outstanding release gates remain.

## 2026-12-07 — Native Android beta bootstrap
CI 47875821322 passed at 59dada3. Added separate lk.kitamelayu.app.test config and explicit Android-beta backend guard (verified staging origin only; defaults offline), regression test, local initial native-project generator with isolated folder and exact Capacitor 8.6.0 direct dependencies; web lockfile unchanged. Official v8 tooling chosen for existing Node 22; latest v9 needs Node 24. Native installation, generated transitive lockfile, Gradle, APK and actual device/auth/permissions remain unverified; no native build or deployment performed by assistant. No DB migration, live access or paid resource configuration. CI pending.

## 2026-12-08 — Cloud Android build
CI 47882316422 passed. Owner screenshots confirm Windows staging bootstrap completed, native platform added and sync completed; Android Studio SDK installation underway, no APK compiled. Owner requested GitHub build to avoid local memory pressure. Added manual-only QA branch cloud debug APK workflow with explicit staging public key variable, exact staging URL, isolated build, SDK 36, signature/package verification and seven-day artifact retention. No run dispatched or billing changed; cloud compilation and device verification pending. Fresh debug signing keys may require uninstall before updates; native auth links and sensitive features remain gated.

Cloud APK run 47897781512 failed at SDK installation: sdkmanager unavailable (127); staging variable check, Java and web dependencies passed. Added explicit SDK setup action, pinned major v4, with required platform/build-tools; subsequent compile and artifact verification pending. Push trigger restricted to changes to APK workflow on production-qa. No production changes.

## 2026-12-08 — First installed Android staging beta
Corrected cloud APK run 47898267280 at 69f96c5 passed; accompanying isolated baseline 47898267449 passed. Artifact Kita-Melayu-Beta ID 16094577435, ZIP 4,977,813 bytes, verified available at inspection. Workflow verifies debug signature and package lk.kitamelayu.app.test. Owner explicitly reports APK works on phone. This establishes owner-reported installation/launch, not full native feature acceptance. Next: consolidated fictional staging device smoke tests, native branding/back/keyboard/location/file-picker and auth redirect/session review; native push, scheduler, Storage races, legal and restore gates remain. No production changes, real member data or identity uploads. Keep destructive cleanup disabled.

## 2026-12-08 — Android usability batch A
Owner reported scroll carryover, system back exits, GPS not working, missing camera option, native notifications, launcher icon, module naming, misplaced staff tools/deletion, crowded Matrimony and signup fields. Added root path scroll reset and native back handler, venue location bridge + foreground manifest permissions, Capacitor App/Geolocation/Camera dependencies and brand vector launcher. QA cloud trigger includes source and native template changes. Native camera UI wiring, navigation menu/names, Matrimony simplification and private signup persistence still pending. Push notification delivery requires separately configured infrastructure; no broad media permission or background location requested. CI and device validation pending. No live database changes.

## Android usability batch B
Batch A commit 43949e1: Android run 47989022785 and baseline 47989022704 both passed. Device behaviour remains unverified. Batch B moves role-gated moderation into Profile, account deletion into Settings and member shortcuts out of mobile settings; renames core visible modules, adds native camera actions in avatar/Matrimony photo screens and splits Matrimony profile basics into three steps with unchanged final validation and save. Remaining: complete branding sweep, additional upload screens, match detail density, signup private data and native push. CI/device tests pending for this commit. No live changes.

## Android usability batch C — signup and names
Batch B at 02bd1d4 passed Android 47990061080 and baseline 47990061247. Added three-step signup with full name, email, private phone, confirmed password, birth date/age in Asia/Colombo, adult confirmation, employment status (including Student), occupation/course and terms. Self-declared details are saved as Supabase Auth user_metadata.registration_details, not in member-readable profiles or Matrimony; Auth metadata is visible to the account and authorized Auth operators and may appear in its own token, never trust it for authorization or verified age. Client validation only; no new database enforcement, editable private account screen or phone verification yet. Existing accounts unaffected. Accept six or eight digit email OTPs; actual staging delivery/verification still pending. Added six focused helper tests; updated visible Roots, Janazah and services headings. New CI and device results pending; no migration or live changes.

## Android usability batch D — shared capture and profile density
Batch C at a820c53 passed Android 47990932857 and isolated baseline 47990932909. Owner asked to preserve questionnaire, compatibility and mandatory approval; compared source tree hashes against pre-mobile d7aba11: compatibility, questionnaire, service and Matrimony migration files unchanged. Added shared native capture control with pending guard and account/unmount invalidation; reused existing file selection and upload paths in avatar, Matrimony photographs, community feed/group/chat, event cover/gallery, association logo/cover, Janazah and ordinary service photos. Heritage/audio/document archival inputs remain original-file selection; no identity document changes. Profile detail now collapses personal details, intentions and shared answers; calculations and disclosure checks unchanged. Native camera error/permission and actual device tests pending. No live or staging DB changes. Native push remains separate infrastructure task.

## 2026-12-08 — Android startup hotfix
Batch D b158366 passed isolated baseline 47992042407 and Android build 47992042461; owner supplied root route error screen after install. Actual device stack trace unavailable. Inspection found a concrete likely cause: direct injected Capacitor native bridge addListener may return a synchronous handle, but Root called handle.catch and handle.then unconditionally. Normalize synchronous/asynchronous listener handles, catch registration and disposal failures, and invalidate callbacks on disposal. Five targeted tests for actual bridge return shapes, rejection, throw and web fallback. Corrected build/device startup not yet verified. No database, Matrimony compatibility or permissions changes.

Hotfix 3842a7d Android 47993983711 passed. Baseline 47993983562 typechecks, database suite, build and all five new native bridge tests passed; 128/129 UI tests passed. Existing effect-body guard rejected concise root useEffect even though it returns a cleanup function. Changed to explicit block and return; guard unchanged. Replacement CI and device evidence pending.

## 2026-12-08 — Matrimony staging feedback: pending reviews and discovery
Owner reports in-person-only ID, missing suggestions for two self-declared matching profiles and no staff alerts. Existing document gate is deliberately off pending verified deletion; no gate lifted. Added separate front/back NIC/licence selection and on-device single combined review image (one private object; no change to cleanup contract). Passport photo/details page uses one file. New migration 0037 triggers generic staff-only notifications on pending application or identity request, excluding applicant and restricted staff, with existing-queue one-time backfill. Moderation opens correct tab. Suggestions refresh and explain mutual eligibility; no scoring or eligibility predicate changes. Added actual reciprocal discovery and notification regression assertions. Owner's two accounts not inspected; approval, identity, visibility, preferences and existing interests must be checked in staging. Real ID uploads remain blocked; staging migration 0037 and CI/device verification pending. No live changes.

0037 initial build 47996869050 passed; baseline 47996868996 failed on an untyped profile.updated_at dependency and a verification notification test that counted four pre-existing fixture alerts as new ones. 129/129 UI tests passed; reciprocal suggestions passed. Fixed dependency to typed public_id/preferences and measured alert increment (+2), preserving alert/security logic and tests. Replacement CI pending; do not apply migration before green baseline. Prior startup fix 2308df1 both workflows passed; physical device verification outstanding.

## 2026-12-08 — About Me step hotfix
0037 correction d9b99e3 passed baseline 47997603350 and Android 47997603285. Owner reports Work Continue skips About Me. Likely dynamic Continue-to-submit button default action; changed to separate keyed type=button controls, prevented implicit form submissions and added synchronous save guard. Regression exercises actual three-step ProfileForm, implicit submit rejection, Back preservation and explicit saved payload. No changes to compatibility, approvals or ID safety gates. CI and owner verification pending. Migration 0037 now eligible for staging dry-run/apply; owner has not confirmed application. Remote ID remains disabled until secure scheduled deletion verified with disposable staging fixtures.

## 2026-12-08 — Custom answers on shared profiles
Owner screenshot confirms reciprocal 96% match and missing custom-only hobbies while canonical hobbies show. Source confirms custom text is stored and scored but historical shared-answer builder deliberately omits it. 0038 retains default privacy and adds explicit per-question share_custom_* consent validated by existing text guard and section opt-in; no scoring/eligibility or mandatory review changes. Custom-only, mixed and scalar display uses server-filtered payload. Tests cover consent, section exclusion, contact guard, revocation, custom-only display. Prior About Me hotfix UI test passed; typecheck failed because incomplete typed fixture, now completed. CI and staging migration 0038 pending. Real ID upload gate unchanged.

## 2026-12-08 — Remote verification UX, Matrimony deletion and native alerts
Owner requests online ID rather than in-person, deletion within Your spaces > Matrimonial profile, and native permissions/notifications in same build. Removed new in-person request UI; existing requests remain withdrawable/reviewable. Online form retains secure upload gate, availability retry and explicit unavailable state. Moved existing confirmed transactional Matrimony deletion into profile page, community account preserved. Added Capacitor LocalNotifications 8.0.0, Android POST_NOTIFICATIONS and explicit opt-in on notification inbox; generic device notification on account-scoped realtime INSERT, no sensitive lock-screen content. This is connected-app local delivery, not background FCM push. Existing GPS/camera integration retained. Actual staging document cleanup schedule/verification and Firebase configuration not performed; CI and device checks pending. No database or production changes.

## 2026-12-08 — Online ID cleanup activation preparation
6b47045 baseline 48003901782 and Android 48003903992 passed. Owner explicitly asks to proceed with online ID verification. Existing decision/withdrawal transaction clears document reference and queues removal; reviewer app attempts immediate deletion; worker fallback still needs hosted schedule. Worker now checks Storage remove API error before confirming; no automatic enablement or production access. Added exact synthetic-only staging probe and activation checklist docs/REMOTE_ID_STAGING.md. Owner must execute hosted Storage/SQL/Edge/Cron steps because no Supabase connector is available. Gate remains off pending real evidence. CI for this commit pending.

## 2026-12-08 — Scoped multi-bucket cleanup preparation
Owner screenshots show staging cron and pg_net installed; private ID bucket initially empty, manual synthetic probe queued/confirmed (metadata absent), four scheduled dry-runs HTTP 200 at 07:25–07:40 UTC, manual destructive empty-queue HTTP 200, upload toggle enabled, subsequent verification document queued 07:56:15 UTC with one unsuccessful immediate attempt and metadata present at ~07:57 UTC. Actual scheduled removal still unconfirmed. Owner requests other development while job runs. Preserve current deployed configuration; do not manually remove that queued file. Added backward-compatible comma-separated explicit MEDIA_CLEANUP_BUCKET scope, per-bucket claims, identity priority, bounded total <=25, no global destructive claim, per-bucket counts, failure isolation and scope tests. Updated moderation copy and refresh. Do not redeploy or broaden staging scope until current scheduled ID result verified and avatar queue targets checked; no new categories enabled. No live changes. CI pending; Deno deployed execution remains separate.

## 2026-12-08 — Staging web release package
Added QA-only workflow for an independently downloadable static staging web artifact, exact staging config and generated live key exclusion, noindex checks and size budget; no host credentials or deployment. Existing Android build and original Figma deployment unchanged. Added hosting/auth/backup handoff runbook docs/WEB_RELEASE_QA.md. Owner has not chosen/authorized public host, domain or production release. Actual workflow result and hosted smoke tests pending. No live or staging database changes; current ID cleanup test left running unchanged.

## 2026-12-08 — Release policy drafts
24122e8 staging web package 48015949944 and baseline 48015949867 passed; 7af80d3 Android 48015719879 and baseline 48015719991 passed. Added review-only privacy, terms, community guidelines and release review under docs/legal. Checked current DPA official background (16 Nov 2026 status) and Google Play User Data/account deletion guidance; legal controller/contact, retention and processing grounds, processor region/transfer details, policy approval, versioned consent and external deletion resource remain blockers. No legal compliance claim, no policy publication or runtime changes. Current staging scheduled ID removal not yet evidenced; deployed worker unchanged. No production changes.

## 2026-12-08 — Backup and recovery preparation
08fed4a baseline 48017516570 passed. Added docs/BACKUP_RECOVERY_QA.md based on current official Supabase backup/restore guidance: Free plan manual export, separate object bytes, Auth and migration history, managed-schema policy customizations, encrypted storage and disabled external jobs during isolated rehearsal. Proposed RPO/RTO subject to owner review; no hosted backup or restore performed, no paid service or live access. Actual scheduled ID removal and multi-bucket redeployment remain pending owner evidence.

## 2026-12-08 — Staging cleanup evidence and Firebase client build preparation
Owner screenshots show synthetic verification queued 07:56:15 UTC, confirmed 08:15:03 UTC, attempts 2, Storage metadata absent; matches scheduled retry timing, no independent download or actual scheduled response correlated yet. Both pending queues zero. Updated multi-bucket worker deployed by owner; HTTP 200 dry-run and destructive empty-queue results for matrimony-verification,avatars verified. Actual combined-bucket deletion still outstanding; ID toggle restoration not confirmed. Existing hosted cleanup left unchanged. Added optional validated Firebase Android client config and pinned Capacitor 8 push plugin, no client registration or sender activated. Dedicated staging Firebase project and two GitHub public-config variables required; no credentials requested in chat, no live changes. Five config guard tests integrated into baseline. CI and configured native build pending. docs/PUSH_NOTIFICATIONS_QA.md records steps and remaining token/sender/device gates.

## 2026-12-08 — Push registration foundation
977b2c6 isolated CI 48020595223 and Android 48020595059 green (before owner corrected Firebase variables). Owner reports correct staging Firebase configuration variable set; new Android workflow verifies optional native JSON project/package before Gradle. Migration 0039 adds private, session-bound registration store, verified-email active account checks, bounded per-account devices, explicit expected account, opaque status/revoke RPC, token/installation collision denial, server Auth session and account cascade. Uses auth.sessions and session_id JWT claim per official Supabase session documentation; isolated harness stubs both, hosted behavior must be tested. Added 20 targeted DB assertions. No token collection, sender, delivery activation or production change. Client opt-in, native token refresh/logout failure handling, bounded delivery queue, FCM credentials and device tests still pending. Do not apply migration until green baseline. Staging cleanup remains unchanged.

0039 initial CI: Android 48022479982 passed with logs explicitly confirming Firebase native client configured and verified; staging web 48022480012 passed. Baseline 48022479950 failed during harness initialization due to accidental single-dollar SQL quoting in stub auth.jwt. Restored dollar-quoted delimiters; no migration or security assertion changes. Registration tests have not run successfully yet. Keep 0039 unapplied until green replacement CI.

## 2026-12-08 — Native push registration controls
Added explicit opt-in and opt-out on native notifications screen, same-account checks before and after permission/token acquisition, listener cleanup, bounded token wait, expected-user RPC, private random installation identifier, generic errors (no token display/logging). Logout attempts native unregister before server signout; failed native unregister does not block signout; server session cascade intended as additional protection. Four mocked native tests. No sender enabled; persistent token rotation/renewal, failed logout/account-switch races, actual hosted Auth session behavior, notification tap handling, pending-registration cancellation and device tests remain release gates. 0039 still requires successful full regression before hosted application. No new migration in this batch; no production changes.

## 2026-12-08 — Automatic notification UX
Owner requested no manual device registration. Removed register/unregister cards from Firebase-enabled inbox; signed-in mount automatically checks Android permission and requests once per installation, then silently registers. Refresh on visible/online/startup, weekly in-memory success throttle; denied permission best-effort revoke; logout pauses sync and explicitly attempts revoke/unregister. Two additional mocked tests. Existing local alerts retained and no sender enabled. Android 48023653576 and staging web 48023653581 passed previous commit; baseline still running at inspection. New CI and real-device tests pending. No migration change or hosted deployment. Remaining: robust account-switch/late token race handling, simple preferences, secure sender, expiry and token pruning, hosted session behavior. Do not claim background delivery active.

## 2026-12-08 — Push delivery queue
Automatic registration commit a1fc6c4: baseline 48024292494, Android 48024292483, web 48024292477 passed. New migration 0040 queues future inbox notifications only for matching registered device recipients; no backfill, text or token in queue, protected service RPCs, 10-row bounded claim/lease, read/session/expiry/active-account recheck, capped retries, compare-token invalidation, logout/delete cascades. Twelve isolated assertions added; new CI pending. No sender, scheduler, credentials or hosted changes. Actual inbox coverage (especially message coalescing), configured Auth timeouts, late account switch race and external delivery remain unverified. 0039 and 0040 to be applied only after green tests.

## 2026-12-08 — Category-specific notification alerts
Owner requested recognisable Janazah and match alerts instead of generic updates. Added shared exact-kind lock-screen copy mapping for local notifications and future FCM sender. No raw title/body/link/name/score; unknown kinds fall back to safe generic text. Actual accepted matrimonial interests create introductions; map accepted to New Matrimony match; reserved matrimony_match kind is not a new suggested-match event producer. Local delivery verifies realtime recipient and uses distinct per-process notification IDs instead of one fixed ID. 0041 adds service-only leased envelope token+kind; 3 DB assertions, 4 copy tests. CI pending. No hosted migration, schedule, or sender activated. Category on lock screen reveals module involvement; Android notification visibility remains user-controlled. Sender must use the shared copy mapping.

## 2026-12-08 — Firebase category sender and fast release handoff
0040 baseline 48025866806 passed; 0041 Android 48026367394 and web 48026367399 passed, baseline still running at inspection. Added push-delivery Edge Function with POST secret and strict environment guard, disabled-by-default preview, service account OAuth JWT WebCrypto, FCM HTTP v1 fixed category payload, bounded queue claims, private visibility/short TTL, explicit UNREGISTERED invalidation, aggregate results only; four mocked payload tests. Foreground local alerts limited to visible app. Owner asked to move to production quickly; no remote deploy access, no signing key, no hosted migration/backup evidence or production Firebase project yet. Production sender guard requires separate project and approval. docs/PUSH_RELEASE_STAGING.md gives combined staging steps. Deno hosted execution and real FCM delivery not verified, no secrets configured by agent, no live changes.

## 2026-12-08 — Production candidate packaging
Added explicit guarded production web and unsigned Android APK/AAB generator path, separate production Firebase project/package and public key variables, package-only approval gate. Existing staging configuration unchanged. No signing, deployment, merge to main or live DB access. Production workflow skips absent approval; real package not yet built. New config test prevents reuse of staging Firebase project. Owner must approve package variables, test staging delivery and verify production migration/backup/legal/hosting/signing readiness. docs/PRODUCTION_CANDIDATE.md records limitations.

## 2026-12-08 — Simplify member UX before release
Owner confirmed 0039–0041 applied and push-delivery deployed to staging ref zbzncfkkqyselzaojqih. Firebase sender secrets/delivery remain unverified. New shared photo-source chooser for Matrimony ID (front/back/passport) and Janazah photos, native camera or gallery/files, private capture, ID 2400px capture maximum, existing consent/combined ID checks unchanged. Compact Janazah prayer/burial map dialog with pin/explicit location/confirm/clear, no raw coordinates or card explanations, optional address retained for legacy/manual venue records. Family details optional label; selected verification and Janazah text shortened, consent remains. Root native Back closes native dialog first, exits from Home even with history; detail routes use history/fallback; no generalized unsaved-form protection implemented. Four native Back tests added. New CI/physical Android camera and map/back testing pending. No SQL changes or production deployment. Wider copy and photo-picker rollout not exhaustive.

## 2026-12-08 — First-launch native permissions
Owner requested Android notification and foreground location prompts immediately after installation/first launch, instead of feature-button-only prompts. Root starts sequential native prompts after splash/readiness, independent of sign-in; one attempted prompt per installation/permission, approximate location respected, failures/denials nonblocking. No location read, background location permission, token collection for guests or web permission prompt on launch. Signed-in push registration is silent and reruns when startup permission flow completes. Six mocked tests; physical Android first-install and existing-upgrade behavior still need testing. No migrations or hosted changes.

## 2026-12-08 — Immediate push wake-up and Android presentation fixes
Owner reports all seven earlier Android checks passed, staging sender dryRun200, live synthetic FCM result claimed4 sent2 invalid1 unconfirmed1 HTTP500. Added 0042 cascade-skip completion fix and five DB assertions (likely explanation, exact cause unverified). Staging-only owner SQL operation pg_net after-insert wake with Vault secret, two-second coalescing, minute cron fallback; no automatic installation or secret access from repo. Sender must be deployed with no gateway JWT verification only while strong independent secret guard remains; verify rejected unauthenticated calls. Shared Sheet portals to body, removes problematic blur/transforms, native Back closes sheet; two tests. Generated native MainActivity dark canvas/system bars, light icons, preserves Android system navigation and Capacitor insets; Android 15+ enforced edge-to-edge visual result needs phone testing. No actual deployment or live changes; CI pending. See docs/PUSH_AUTOMATION_STAGING.md.

## 2026-12-08 — Regression test timing fix
Run 48043815236 passed typecheck, strict unused-code check, isolated database regressions (including 0042) and build, but 1 of 157 frontend tests failed: direct native-back simulation called the close button outside React act and asserted synchronously before state committed. Wrapped dispatch in act while preserving the assertion and implementation. Android 48043815150 and staging web 48043814924 succeeded. Re-run pending; no hosted changes.

## 2026-12-08 — User feedback batch
User confirmed 0042 migration applied, push-delivery redeployed and one-minute fallback cron installed on staging; actual automatic delivery not confirmed. New 0043 saves signup city privately in registration Auth metadata and selected district in existing profile; new valid signup defaults to ALL Janazah alerts. Existing choices preserved (empty may mean opted out); old test accounts must enable All districts manually. No prior notifications replayed. 0044 ephemeral member-only typing status (six-second expiry, no drafts, own user guard, existing conversation send authorization, active/block/group checks); both chats poll every 2.5s while visible/sendable, throttle input and clear on inactivity/send/blur. Contain horizontal page overflow and Matrimony tabs; auto-centre new pin map with native foreground location, preserve saved pins and don't auto-save coordinates. New regression assertions; physical device tests/CI pending. No staging migration applied or production changes by agent.


## 2026-12-10 — Business links, structured names, Family Roots and unified inbox

- Implemented optional HTTPS normalization for service listing links, structured signup name parts (legacy full_name retained), and editable name prefill for family setup.
- Unified community/group and Matrimony inbox presentation and search without combining their backend authorization; added member discovery and group creation entry points.
- Expanded guided tree creation (self, parents, maternal/paternal grandparents and optional siblings at each generation), maiden/birth surname and historical details, plus mobile living-status dropdowns. Sequential setup preserves a partially saved tree if an error occurs. Detailed records and documents remain editable after setup.
- Migration `0045_family_directory_and_member_claims.sql` adds explicit historical-directory sharing, surname/birth-surname search and read-only deceased-adult previews, with existing per-record discovery controls and blocked/restricted/minor protections. Existing private trees remain private until explicitly shared. Account candidates match discoverable verified community full names (including birth surname alternatives) and require explicit confirmation; no automatic identity links. Existing historical suggestion and connection-request workflow remains in use.
- Added isolated database regressions and structured-name regression. Intermediate commit `a7cfc62` passed typecheck and strict unused-code checks (run 48377869713); full latest code commit `af25083` QA run 48378148670 and Android build 48378148560 were queued at last inspection. No full verification or physical-device testing claimed.
- Staging migration 0045 is NOT applied. Do not deploy to production or expose existing private trees. Verify latest QA and APK before applying migration 0045 to the explicitly linked staging project and testing.


## 2026-12-10 — Staging build 59 follow-up
Owner confirmed 0045 applied to staging, reported surname branch lookup/relative picker gaps, tile overlap and remaining phone fields. 0046 adds consented branch-name lookup (including empty shared branches), current/birth surname leads on owned tree/person, and voluntary allowlisted social links via private storage and explicit RPCs. Existing global and per-tree opt-ins remain necessary; no private living records published or cross-tree links auto-confirmed. Family picker searches discoverable profiles, previews limited community data and fills editable names; identity confirmation remains separate. Added surname notice, wider tiles prioritising middle and surnames, mobile edge labels hidden (relationships remain visible in detail), optional +94 defaults and validation in business/mosque, association, event and Janazah forms. Tests cover branch-only search, maiden name on living source, privacy revocation, socials and optional phone defaults. No staging/production deployment. Latest CI and real-device testing pending; surname leads are in-app, not new push notifications. A living person's cross-tree identity still needs the person's own consent/confirmed account links.


## 2026-12-10 — Account-linked family branches
Follow-up on reported duplicate local tiles, surname results and generation terminology. 0047 preserves selected account IDs, atomically creates/reuses one record per account per tree and requests member confirmation; existing manual records may invite a selected account despite different spellings. Confirmed account identity anchors direct live branch references and read-only shared graph, subject to both tree owners' existing sharing/discovery settings and new subject-controlled consent. Shared previews/search include individually shared deceased adults and consenting confirmed living adults; private living people, children, hidden edges and documents stay private. Branch references are not automatic ancestry assertions or duplicate imports; private trees require separate collaboration access. Renamed selected generation to Current generation, display focus name. Tests added for differently spelled records, pending/reused claims, consent and revocation, read-only access, branch-name search and visible ancestry. No staging changes or deployment. Latest QA/device verification pending.


## 2026-12-10 — UI polish pass 1
Preserved black/champagne and ivory/gold themes, KM brand, routes, permissions and all module names. Refined mobile Home branding and density, removed misleading Demo content badge from real Home, clarified Explore filtering and removed duplicated Organisation/Family Roots tiles, added direct member discovery entry, refined unified inbox unread styling, larger wrapping shared controls, safe-area-aware bottom navigation, wrapping sheet/header titles, field focus/validation and neutral feedback toasts. No additional migration, dependency or backend change. Added shared component regression tests. Actual phone screenshots/visual QA and complete CI remain pending. Includes previous unverified 0047 changes; no staging deployment authorised here.


## 2026-12-23 — Missing authentication emails
- Base 9e16c40c06b7daec8f5b19d4c28bef55e8051823. Inspection of VerifyEmail and ForgotPassword found resend controls but no Spam or Junk guidance. Added one shared reminder to registration verification and successful reset requests. Preserved the neutral account-existence message, code lengths, cooldown and link routes.
- Added isolated regression tests in src/test/email-delivery.test.tsx covering verification resend, reset failure and success. QA and packaging results belong to the new commit’s Actions runs. No live member, Supabase configuration or inbox tests performed.
