# Staging remote identity verification activation
Owner authorizes synthetic-only staging ID cleanup validation. Never collect real IDs in staging. Exact project zbzncfkkqyselzaojqih, never ogowsnshdffnzccimqsp. Latest green isolated CI 48003901782 and Android 48003903992 at 6b47045. Confirm migrations through 0038 and deployed worker version.
## 1. Read-only preflight (staging SQL Editor)
```sql
select key,value from public.matrimony_config where key in ('document_uploads','document_cleanup_ready');
select id,public,file_size_limit,allowed_mime_types from storage.buckets where id='matrimony-verification';
select count(*) as stored_objects from storage.objects where bucket_id='matrimony-verification';
select count(*) as pending_documents from public.matrimony_document_cleanup where confirmed_at is null;
select count(*) as pending_requests from public.matrimony_verification_requests where document_path is not null;
select extname from pg_extension where extname in ('pg_cron','pg_net','supabase_vault');
```
For a clean isolated probe require both switches false, private bucket, zero objects/pending documents/pending requests. If not, stop and investigate; do not sweep. Use only a disposable image labelled TEST NOT AN ID, no identifying data.
## 2. Storage probe
In dashboard Storage > matrimony-verification, create folder 00000000-0000-0000-0000-000000003900 and upload probe.jpg (a real JPEG image, no real ID). Confirm download works before deletion. Queue exactly this object:
```sql
do $$
begin
 if exists(select 1 from public.matrimony_config where key in ('document_uploads','document_cleanup_ready') and value='true'::jsonb)
 or exists(select 1 from public.matrimony_document_cleanup where confirmed_at is null)
 or exists(select 1 from public.matrimony_verification_requests where document_path is not null)
 or (select count(*) from storage.objects where bucket_id='matrimony-verification')<>1
 or not exists(select 1 from storage.objects where bucket_id='matrimony-verification' and name='00000000-0000-0000-0000-000000003900/probe.jpg')
 then raise exception 'Probe preflight failed; no changes'; end if;
 insert into public.matrimony_document_cleanup(path,user_id,queued_at)
 values('00000000-0000-0000-0000-000000003900/probe.jpg',null,now()-interval '16 minutes');
end $$;
```
The backdated timestamp applies only to the exact disposable probe, to avoid waiting through the normal grace period. Never backdate a real request. Set MEDIA_CLEANUP_BUCKET=matrimony-verification, MEDIA_CLEANUP_ENABLED=false, expected URL exact staging. Deploy updated worker using explicit staging project ref; keep JWT verification on, private invocation secret unchanged. Test POST {} using existing authorised dashboard test and x-cleanup-secret, expect eligible=1, scope=matrimony-verification. Bad or missing secret must return 401. After confirming only this probe is eligible, set enabled=true and invoke once. Expect claimed=1 confirmed=1 deferred=0. Verify Storage dashboard no longer lists or downloads the object and queue confirmed_at is set. No direct DELETE against storage.objects.
```sql
select confirmed_at is not null as confirmed,
 not exists(select 1 from storage.objects where bucket_id='matrimony-verification' and name=q.path) as storage_metadata_absent
 from public.matrimony_document_cleanup q where path='00000000-0000-0000-0000-000000003900/probe.jpg';
```
Restore enabled=false if any failure. Do not treat queue confirmation as proof of backup erasure or prior signed-URL revocation.
## 3. Recurring cleanup, then upload activation
Configure staging Cron to call the existing function every five minutes via pg_net using the required gateway credential and x-cleanup-secret from Vault, not plaintext in a cron command. See https://supabase.com/docs/guides/functions/schedule-functions. Keep exact URL and bucket scope. Confirm actual HTTP 200 with counts, not only cron SQL success; check repeated invocation, retry and that a still-referenced dummy document cannot be removed. Verify synthetic review approve/reject/withdraw and failed upload cleanup. Only after this evidence, the owner may set document_cleanup_ready true using trusted staging SQL Editor, then enable document uploads in Matrimony moderation > Document handling. Keep separate application approval. If job stops, disable uploads, retain queues and fix worker. No automatic production activation. No real ID data until independent access, retention and deletion checks and owner/legal approval.

## Multi-bucket follow-up (after current ID test)
The new worker accepts the existing MEDIA_CLEANUP_BUCKET variable as a comma-separated explicit scope. Keep the current deployment unchanged while the scheduled ID test is pending. After confirming synthetic ID removal and reviewing avatar queue targets, redeploy updated worker to staging with destructive mode off, set MEDIA_CLEANUP_BUCKET=matrimony-verification,avatars, verify both per-bucket dry-run counts and referenced-file protection, then enable only with owner authorization. The same cron job and Vault credentials remain valid. Other buckets require independent safety evidence. Total claim budget is at most 25 per invocation; each configured bucket gets reserved capacity, identity documents first. HTTP 500 indicates any bucket claim failed; deferred records require operator review. A single-bucket response remains backward compatible. Disable destructive mode if unexpected results occur. No production configuration changes.
