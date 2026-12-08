// Deploy only to a separately configured staging project first.
// Never include the service role key or invocation secret in a client build.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'

const response = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405)
  const secret = Deno.env.get('MEDIA_CLEANUP_SECRET')
  if (!secret || req.headers.get('x-cleanup-secret') !== secret) return response({ error: 'Unauthorized' }, 401)
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key || Deno.env.get('MEDIA_CLEANUP_EXPECTED_URL') !== url) return response({ error: 'Project configuration mismatch' }, 503)
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const allowed = new Set(['avatars','janazah-photos','matrimony-verification','matrimony-photos','genealogy-archive','community-media','services-media'])
  const bucket = Deno.env.get('MEDIA_CLEANUP_BUCKET')
  if (bucket && !allowed.has(bucket)) return response({ error: 'Invalid cleanup bucket configuration' }, 503)
  if (Deno.env.get('MEDIA_CLEANUP_ENABLED') !== 'true') {
    const { data, error } = bucket ? await db.rpc('media_cleanup_preview_bucket',{_bucket:bucket}) : await db.rpc('media_cleanup_preview')
    return error ? response({ error: 'Preview failed' }, 500) : response({ dryRun: true, eligible: data, scope: bucket ?? 'all-managed-buckets' })
  }
  if (!bucket) return response({ error: 'Explicit cleanup bucket required for destructive mode' }, 503)
  const { data, error } = await db.rpc('media_cleanup_claim_bucket', { _bucket: bucket, _limit: 25 })
  if (error) return response({ error: 'Claim failed' }, 500)
  let confirmed = 0, deferred = 0
  for (const item of data ?? []) {
    const args = { _bucket: item.bucket, _path: item.path, _token: item.token }
    if (item.bucket !== bucket || typeof item.path !== 'string') { deferred++; continue }
    const ready = await db.rpc('media_cleanup_ready', args)
    if (ready.error || ready.data !== true) { deferred++; continue }
    // Storage API removes actual object bytes. No direct storage metadata deletion.
    try {
      const removed = await db.storage.from(item.bucket).remove([item.path])
      // A Storage API error is not deletion evidence. Leave the lease for retry.
      if (removed.error) { deferred++; continue }
      // Finish independently verifies metadata absence and records retry backoff.
      const result = await db.rpc('media_cleanup_finish', args)
      if (!result.error && result.data === true) confirmed++
      else deferred++
    } catch {
      // An ambiguous network failure leaves the lease/queue intact; the next invocation can retry.
      deferred++
    }
  }
  return response({ dryRun: false, scope: bucket, claimed: data?.length ?? 0, confirmed, deferred })
})
