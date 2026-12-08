// Deploy only to a separately configured staging project first.
// Never include the service role key or invocation secret in a client build.
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'

import { cleanupPlan } from './scope.ts'

const response = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405)
  const secret = Deno.env.get('MEDIA_CLEANUP_SECRET')
  if (!secret || req.headers.get('x-cleanup-secret') !== secret) return response({ error: 'Unauthorized' }, 401)
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key || Deno.env.get('MEDIA_CLEANUP_EXPECTED_URL') !== url) return response({ error: 'Project configuration mismatch' }, 503)
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const enabled = Deno.env.get('MEDIA_CLEANUP_ENABLED') === 'true'
  let plan: ReturnType<typeof cleanupPlan>
  try {
    plan=cleanupPlan(Deno.env.get('MEDIA_CLEANUP_BUCKET'),enabled)
  } catch {
    return response({error:'Invalid or missing explicit cleanup bucket configuration'},503)
  }
  const scope=plan.buckets.length===1?plan.buckets[0]:plan.buckets.length?plan.buckets.join(','):'all-managed-buckets'
  if (!enabled) {
    if(!plan.buckets.length){
      const {data,error}=await db.rpc('media_cleanup_preview')
      return error?response({error:'Preview failed'},500):response({dryRun:true,eligible:data,scope})
    }
    const results:Record<string,number>={}
    for(const bucket of plan.buckets){
      const {data,error}=await db.rpc('media_cleanup_preview_bucket',{_bucket:bucket})
      if(error||typeof data!=='number')return response({error:'Preview failed',scope},500)
      results[bucket]=data
    }
    const eligible=Object.values(results).reduce((a,b)=>a+b,0)
    return response({dryRun:true,eligible,scope,...(plan.buckets.length>1?{buckets:results}:{})})
  }
  const totals={claimed:0,confirmed:0,deferred:0}
  const results:Record<string,{claimed:number;confirmed:number;deferred:number;error?:string}>={}
  let failed=false
  for(const bucket of plan.buckets){
    const {data,error}=await db.rpc('media_cleanup_claim_bucket',{_bucket:bucket,_limit:plan.limitPerBucket})
    if(error){failed=true;results[bucket]={claimed:0,confirmed:0,deferred:0,error:'Claim failed'};continue}
    let confirmed = 0, deferred = 0
    for (const item of data ?? []) {
      const args = { _bucket: item.bucket, _path: item.path, _token: item.token }
      if (item.bucket !== bucket || typeof item.path !== 'string' || typeof item.token !== 'string') { deferred++; continue }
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
      const counts={claimed:data?.length??0,confirmed,deferred}
    totals.claimed+=counts.claimed
    totals.confirmed+=counts.confirmed
    totals.deferred+=counts.deferred
    results[bucket]=counts
  }
  return response({dryRun:false,scope,...totals,...(plan.buckets.length>1?{buckets:results}:{}),...(failed?{error:'One or more bucket claims failed'}:{})},failed?500:200)
})
