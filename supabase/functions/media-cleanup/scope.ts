// Explicit operator allowlist. Never infer destructive scope from the request.
const allowed=new Set(['avatars','janazah-photos','matrimony-verification','matrimony-photos','genealogy-archive','community-media','services-media'])
export function cleanupPlan(config:string|undefined,enabled:boolean){
 if(!config){
   if(enabled)throw new Error('Explicit cleanup scope required')
   return {buckets:[] as string[],limitPerBucket:0}
 }
 const buckets=config.split(',').map(v=>v.trim())
 if(buckets.some(b=>!allowed.has(b))||new Set(buckets).size!==buckets.length)throw new Error('Invalid cleanup scope')
 // Reserve capacity for each configured bucket; review documents first.
 buckets.sort((a,b)=>Number(b==='matrimony-verification')-Number(a==='matrimony-verification'))
 return {buckets,limitPerBucket:Math.floor(25/buckets.length)}
}
