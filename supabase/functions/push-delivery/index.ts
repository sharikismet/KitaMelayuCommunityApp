import {createClient} from 'npm:@supabase/supabase-js@2.119.2'
import {accessToken,parseAccount,send,type Outcome} from './fcm.ts'
const STAGE='https://zbzncfkkqyselzaojqih.supabase.co'
const LIVE='https://ogowsnshdffnzccimqsp.supabase.co'
const STAGE_FCM='kita-melayu-734ae'
const response=(data:Record<string,unknown>,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}})
Deno.serve(async req=>{
 if(req.method!=='POST')return response({error:'Method not allowed'},405)
 const secret=Deno.env.get('PUSH_DELIVERY_SECRET')
 if(!secret||secret.length<32||req.headers.get('x-push-secret')!==secret)return response({error:'Unauthorized'},401)
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
 if(!url||!key||url!==Deno.env.get('PUSH_EXPECTED_URL')||(url!==STAGE&&url!==LIVE))return response({error:'Project configuration mismatch'},503)
 const project=Deno.env.get('PUSH_FIREBASE_PROJECT_ID')??''
 if(url===STAGE&&project!==STAGE_FCM || url===LIVE&&(project===STAGE_FCM||! /^[a-z][a-z0-9-]{4,29}$/.test(project)||Deno.env.get('PUSH_PRODUCTION_APPROVAL')!=='approved'))return response({error:'Firebase environment mismatch'},503)
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}})
 const preview=await db.rpc('push_delivery_preview')
 if(preview.error||typeof preview.data!=='number')return response({error:'Queue preview unavailable'},503)
 if(Deno.env.get('PUSH_DELIVERY_ENABLED')!=='true')return response({dryRun:true,eligible:preview.data})
 if(preview.data===0)return response({dryRun:false,claimed:0,sent:0,retry:0,invalid:0,skip:0,unconfirmed:0})
 let access:string
 try{access=await accessToken(parseAccount(Deno.env.get('PUSH_FIREBASE_SERVICE_ACCOUNT')??'',project))}
 catch{return response({error:'Firebase authorization failed'},503)}
 const claimed=await db.rpc('push_delivery_claim')
 if(claimed.error||!Array.isArray(claimed.data))return response({error:'Queue claim failed'},503)
 const totals={sent:0,retry:0,invalid:0,skip:0,unconfirmed:0}
 for(const job of claimed.data){
  const args={_id:job.id,_lease:job.lease}
  const result=await db.rpc('push_delivery_envelope',args)
  if(result.error){totals.unconfirmed++;continue}
  const target=result.data
  let outcome:Outcome='skip'
  if(target&&typeof target.token==='string'){
   try{outcome=await send(project,access,target.token,target.kind)}catch{outcome='retry'}
  }
  const done=await db.rpc('push_delivery_finish',{...args,_outcome:outcome,_used_token:outcome==='invalid'?target.token:null})
  if(done.error||done.data!==true)totals.unconfirmed++
  else totals[outcome]++
 }
 return response({dryRun:false,claimed:claimed.data.length,...totals},totals.unconfirmed?500:200)
})
