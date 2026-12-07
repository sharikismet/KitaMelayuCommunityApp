import { optimizeDisplayImage } from '@/lib/imageOptimization'
import { friendlyError, supabase } from '@/lib/supabase'

export type ServiceModule='businesses'|'jobs'|'heritage'|'language'|'recipes'|'sports'|'mosques'|'assistance'
export type MosquePin={id:string;title:string;district:string|null;location:string|null;verified:boolean;latitude:number;longitude:number}
export type ServiceCard={id:string;module:ServiceModule;kind:string;title:string;summary:string;category:string|null;district:string|null;location:string|null;verified:boolean;starts_at:string|null;ends_at:string|null;expires_at:string|null;created_at:string;media_path:string|null;saved:boolean;status?:string}
export type ServiceEntry=ServiceCard&{body:string;website:string|null;contact_email:string|null;contact_phone:string|null;external_url:string|null;map_url:string|null;source_url:string|null;source_label:string|null;evidence_kind:string|null;organisation_id:string|null;data:Record<string,unknown>;media:{id:string;path:string;kind:'image'|'document'|'audio';caption:string|null}[];updates:{id:string;title:string;body:string;created_at:string}[];mine:boolean;can_manage:boolean;progress:{confidence:number;quiz_correct:number;quiz_attempts:number}|null;registered:boolean;review_note:string|null}
export type ModerationRow=Pick<ServiceCard,'id'|'module'|'kind'|'title'|'summary'|'category'|'district'|'verified'|'created_at'>&{status:string;owner:string|null;data:Record<string,unknown>}
export type SahabatResult={type:string;id:string;title:string;summary:string;route:string;source:string;rank:number}
export type ServiceIssue={id:string;issue:'claim'|'report';entry_id:string;module:ServiceModule;title:string;reason:string;member:string|null;created_at:string}

async function rpc<T>(fn:string,args?:Record<string,unknown>){const {data,error}=await supabase.rpc(fn,args);if(error)throw friendlyError(error);return data as T}
const ext=(file:File)=>file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g,'')||'bin'

export const communityServices={
  mosquePins:(district='')=>rpc<MosquePin[]>('mosque_map_pins',{_district:district}),
  list:(module:ServiceModule,q='',district='',category='')=>rpc<ServiceCard[]>('services_list',{_module:module,_query:q,_district:district,_category:category,_limit:60}),
  entry:(id:string)=>rpc<ServiceEntry>('services_entry',{_id:id}),
  mine:(module:ServiceModule)=>rpc<ServiceCard[]>('services_mine',{_module:module}),
  saved:(module:ServiceModule)=>rpc<ServiceCard[]>('services_saved',{_module:module}),
  save:(module:ServiceModule,id:string|null,data:Record<string,unknown>)=>rpc<string>('services_save_entry',{_module:module,_id:id,_data:data}),
  toggleSave:(id:string,saved:boolean)=>rpc<void>('services_toggle_save',{_id:id,_saved:saved}),
  claim:(id:string,reason:string)=>rpc<string>('services_claim',{_id:id,_reason:reason}),
  report:(id:string,reason:string)=>rpc<string>('services_report',{_id:id,_reason:reason}),
  update:(id:string,title:string,body:string)=>rpc<string>('services_add_update',{_id:id,_title:title,_body:body}),
  register:(id:string,on:boolean)=>rpc<void>('services_register',{_id:id,_register:on}),
  progress:(id:string,confidence:number,correct?:boolean)=>rpc<void>('language_set_progress',{_id:id,_confidence:confidence,_correct:correct??null}),
  moderation:(module='',status='pending')=>rpc<ModerationRow[]>('services_mod_queue',{_module:module,_status:status}),
  review:(id:string,decision:'approve'|'reject'|'archive',note:string)=>rpc<void>('services_mod_review',{_id:id,_decision:decision,_note:note}),
  issues:()=>rpc<ServiceIssue[]>('services_mod_issues'),
  reviewClaim:(id:string,approve:boolean,note:string)=>rpc<void>('services_mod_claim',{_id:id,_approve:approve,_note:note}),
  reviewReport:(id:string,action:'dismissed'|'actioned',note:string)=>rpc<void>('services_mod_report',{_id:id,_action:action,_note:note}),
  sahabat:(query:string)=>rpc<SahabatResult[]>('sahabat_search',{_query:query,_limit:20}),
  stats:()=>rpc<{approved:Partial<Record<ServiceModule,number>>;pending:number;open_reports:number;pending_claims:number}>('admin_services_stats'),
  async upload(entry:string,module:ServiceModule,file:File,kind:'image'|'document'|'audio'='image'){
    const {data:{user}}=await supabase.auth.getUser()
    if(!user)throw new Error('Sign in required')
    if(kind==='image' && module!=='heritage'){
      if(file.size>10*1024*1024)throw new Error('Images must be smaller than 10 MB.')
      file=await optimizeDisplayImage(file,1600)
    }
    const path=`${user.id}/${module}/${crypto.randomUUID()}.${ext(file)}`
    const {error}=await supabase.storage.from('services-media').upload(path,file,{contentType:file.type,upsert:false})
    if(error)throw friendlyError(error)
    try{await rpc('services_attach_media',{_id:entry,_path:path,_kind:kind,_caption:null})}catch(e){await supabase.storage.from('services-media').remove([path]);throw e}
    return path
  },
  async media(paths:string[]){
    if(!paths.length)return {} as Record<string,string>
    const {data,error}=await supabase.storage.from('services-media').createSignedUrls(paths,300)
    if(error)throw friendlyError(error)
    return Object.fromEntries((data??[]).filter(x=>x.signedUrl).map(x=>[x.path,x.signedUrl!]))
  },
}
