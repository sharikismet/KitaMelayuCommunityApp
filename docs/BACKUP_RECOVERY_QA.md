# Backup and recovery release gate — 8 December 2026
Review-only runbook. No live exports, billing changes or restore operations authorized. Staging project zbzncfkkqyselzaojqih; production ogowsnshdffnzccimqsp. Verify project ref separately before any operation. Never restore over either project during rehearsal.

## Backup scope
- GitHub source, migration history, exact release commit and independently verified build artifacts.
- Database schema, custom roles/grants and data, Auth users and application-specific auth/storage triggers and policies. CLI default schema dump alone is insufficient; explicitly verify contents of Auth data and migration history.
- Storage object bytes separately from database metadata. Reconcile authorized retained objects against manifests, object sizes and checksums. Do not create additional copies of temporary verification IDs; design an approved exclusion and reconciliation procedure for their metadata and queues. Do not copy real private records into staging.
- Configuration inventory: project region, extensions, RLS, bucket visibility/limits, Auth URLs and templates, SMTP, Realtime publications, deployed function revisions, scheduler definitions, device delivery setup. Do not record credential values in repository. Store recovery credentials separately under restricted access. Re-create or rotate Vault secrets in rehearsal instead of using production credentials.

## Staging-only rehearsal
Use exclusively fictional data and a disposable isolated target. Owner approves any new infrastructure and cost. On Windows, verify CLI version and Docker prerequisites; current CLI uses --remote and can resolve an explicit project or connection URL without interactive confirmation. Check official instructions and target before executing. Keep files outside Git, encrypted at rest; never attach dumps to ChatGPT or Actions artifacts. Example staging-only commands after owner verifies current CLI supports them and confirms the staging project:
```powershell
cd C:\Users\Ismet\KitaMelayu-Staging
$ref = (Get-Content supabase/.temp/project-ref -Raw).Trim()
if ($ref -ne 'zbzncfkkqyselzaojqih') { throw 'Wrong project' }
npx supabase --version
npx supabase db dump --help
```
Select an encrypted local backup destination outside the repository, use the exact staging ref and official CLI backup/restore instructions below for roles, schema, data and migration history. Verify each exit status, target and output, record checksums and timestamp. Ensure credentials are not printed or captured in shell history. Restore roles/schema/data and managed-schema customizations using reviewed commands, not a blind replay. Before restore, ensure external calls, cron jobs, webhooks and production endpoints cannot execute. Keep all schedules disabled and no real email/SMS/push delivery. Verify restored RLS and default grants, ordinary member and guest isolation, admin restrictions, sample Auth login, relationships, approval states, fictional storage retrieval and deletion, and database migration history. Confirm no production URL/credentials in the restored configuration. A successful isolated regression suite is not a hosted restore rehearsal.

## Production procedure (separate approval required)
Proposed recovery objectives for owner review: database and eligible media recovery point within 24h, recovery time within one working day, shorter if service requirements demand. Not measured or guaranteed. Define retention, encryption, access controls, off-device backup location, backup ownership and recurring verification before collecting real data. Use a consistent backup window or quiesce writes and reconcile metadata/media. Obtain verified recovery evidence before schema migration; preserve previous build and release commit, plan backward compatibility and forward fixes, never blindly revert database schema or overwrite current records. In an incident disable affected writes/uploads, retain necessary safety evidence, isolate the failure, restore into a clean approved target, verify security and data consistency, then switch traffic only with owner approval. Record actual data loss window and recovery time. Avoid restoring expired or deleted identity documents or reactivating deleted accounts; reconcile deletion tombstones and retention obligations before opening traffic.

## Official references (checked 8 December 2026)
- https://supabase.com/docs/guides/platform/backups — Free plan manual export; database backups omit Storage bytes.
- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore — CLI roles/schema/data, migration history, custom auth/storage schema changes and Vault root-key considerations.
- https://supabase.com/docs/guides/platform/clone-project — paid restore-to-new-project, copied external jobs may run immediately; not approved here.
- https://supabase.com/docs/reference/cli/supabase-db-dump — check installed version/flags before executing.

## Evidence required
Backup timestamp, source ref, release commit, checksum manifest, encrypted location/access owner, scope and exclusions, independent restore destination, restore logs with credentials redacted, Auth/RLS/media verification, job isolation and measured recovery time. Record failures and unresolved scope. Current status: runbook prepared; no hosted backup or restoration verified.
