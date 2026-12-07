import { friendlyError, supabase } from '@/lib/supabase'
import type { Role } from './auth'

async function call<T>(fn:string,args?:Record<string,unknown>):Promise<T>{
  const {data,error}=await supabase.rpc(fn,args)
  if(error)throw friendlyError(error)
  return data as T
}
export type ModuleStatus='enabled'|'maintenance'|'coming_soon'
export type PlatformModule={key:string;name:string;description:string;route:string|null;status:ModuleStatus;visible:boolean;implemented:boolean;moderation_route:string|null;updated_at:string}
export type Overview={
  range:{from:string;to:string};growth:{date:string;registrations:number}[]
  stats:{members:number;verified_accounts:number;registrations:number;organisations:number;events:number;janazah:number;matrimony:number;family_trees:number;community_groups:number;posts:number}
  pending:Record<string,number>;restrictions:number
}
export type AdminMember={id:string;name:string;headline:string|null;district:string|null;email:string;email_confirmed:boolean;created_at:string;status:'active'|'suspended'|'restricted';roles:Role[]}
export type MemberDetail=AdminMember&{updated_at:string;restrictions:{id:string;kind:string;reason:string;active:boolean;imposed_at:string;expires_at:string|null;lifted_at:string|null;lift_reason:string|null}[];history:{action:string;at:string;meta:Record<string,unknown>|null}[]}
export type ModerationQueue={module:string;label:string;count:number;route:string|null;allowed:boolean;note:string|null}
export type Announcement={id:string;title:string;body:string;kind:'notice'|'maintenance'|'important';audience:'members'|'staff';status:'draft'|'scheduled'|'published'|'withdrawn';publish_at:string|null;persistent_notification:boolean;published_at:string|null;created_at:string}
export type AuditRow={id:number;actor_id:string|null;actor:string|null;action:string;target:string|null;meta:Record<string,unknown>|null;created_at:string}
export type Health={database:string;realtime:string;scheduled_jobs:string;scheduled_last_run?:{at:string;announcements:number;reminders:number}|null;native_push:string;server_media_worker:string;matrimony_document_uploads:boolean;cleanup:Record<string,number>;announcements_due:number;restrictions_active:number}
export type PlatformSetting={key:string;value:string;description:string;updated_at:string}

export type StorageCategory={key:string;max_objects:number|null;objects:number;known_bytes:number;unknown_sizes:number;at_or_above_limit:number;above_limit:number}
export type StorageOverview={measured_at:string;objects:number;known_bytes:number;unknown_sizes:number;categories:StorageCategory[];pending_cleanup:number;retry_limit_reached:number;retired_paths:number}

export const adminService={
  storage:()=>call<StorageOverview>('admin_storage_overview'),
  setStorageQuota:(key:string,max:number,expected:number|null,reason:string)=>call<void>('admin_set_media_quota',{_key:key,_max_objects:max,_expected:expected,_reason:reason,_confirm:'UPDATE'}),
  overview:(from?:string,to?:string)=>call<Overview>('admin_overview',{_from:from??null,_to:to??null}),
  moderation:(from?:string,to?:string)=>call<ModerationQueue[]>('admin_moderation_summary',{_from:from??null,_to:to??null}),
  members:(query='',status='all',role='all',before?:string)=>call<AdminMember[]>('admin_members',{_query:query,_status:status,_role:role,_before:before??null,_limit:30}),
  member:(id:string)=>call<MemberDetail>('admin_member',{_id:id}),
  setRole:(target:string,role:Role,enabled:boolean,reason:string)=>call<void>('admin_set_role',{_target:target,_role:role,_enabled:enabled,_reason:reason,_confirm:enabled?'GRANT':'REVOKE'}),
  restrict:(target:string,action:'suspend'|'restrict'|'reinstate',reason:string,expires?:string)=>call<void>('admin_restrict_member',{_target:target,_action:action,_reason:reason,_expires:expires??null,_confirm:action.toUpperCase()}),
  modules:()=>call<PlatformModule[]>('platform_modules'),
  setModule:(key:string,status:ModuleStatus,visible:boolean,reason:string)=>call<void>('admin_set_module',{_key:key,_status:status,_visible:visible,_reason:reason,_confirm:'UPDATE'}),
  settings:()=>call<PlatformSetting[]>('admin_settings'),
  setSetting:(key:string,value:string,reason:string)=>call<void>('admin_set_setting',{_key:key,_value:value,_reason:reason}),
  announcements:(status='all',before?:string)=>call<Announcement[]>('admin_announcements',{_status:status,_before:before??null,_limit:50}),
  activeAnnouncements:()=>call<Pick<Announcement,'id'|'title'|'body'|'kind'|'published_at'>[]>('platform_announcements_active'),
  saveAnnouncement:(id:string|null,data:Record<string,unknown>)=>call<string>('admin_save_announcement',{_id:id,_data:data}),
  publishAnnouncement:(id:string,publish:boolean,reason:string)=>call<void>('admin_publish_announcement',{_id:id,_publish:publish,_reason:reason}),
  publishDue:()=>call<number>('admin_publish_due_announcements'),
  audit:(query='',action='',before?:string)=>call<AuditRow[]>('admin_audit',{_query:query,_action:action,_before:before??null,_limit:50}),
  health:()=>call<Health>('admin_health'),
}
