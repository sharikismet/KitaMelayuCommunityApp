import { optimizeDisplayImage } from '@/lib/imageOptimization'
import { friendlyError, supabase } from '@/lib/supabase'

export type SocialLinks = Partial<Record<'facebook'|'instagram'|'linkedin'|'tiktok',string>>
export type MemberCard = { id: string; name: string; headline: string | null; district: string | null; avatar_path: string | null; connected?: boolean; request_status?: string | null }
export type Post = {
  id: string; body: string; image_path: string | null; audience: 'members' | 'connections' | 'group'; group_id: string | null
  group_name: string | null; announcement: boolean; shared_post_id: string | null; created_at: string; edited_at: string | null
  mine: boolean; author: MemberCard; reaction: string | null; reaction_count: number; comment_count: number; saved: boolean
}
export type Comment = { id: string; parent_id: string | null; body: string; mine: boolean; author: MemberCard; edited_at: string | null; created_at: string }
export type Group = {
  id: string; name: string; category: string; description: string; cover_path: string | null; privacy: 'open'|'private'|'invitation'
  owner_id: string; members: number; my_role: 'owner'|'administrator'|'moderator'|'member'|null; my_status: 'active'|'pending'|'invited'|'declined'|null; requests?: number
}
export type Connection = { id: string; status: 'pending'|'accepted'; direction: 'incoming'|'outgoing'; created_at: string; profile: MemberCard }
export type CommunityConversation = { id: string; kind: 'community_direct'|'community_group'|'community'; status: 'pending'|'accepted'; title: string; avatar_path: string|null; group_id:string|null; muted:boolean; created_by_me:boolean; last_message:string|null; last_at:string; unread:number }
export type ConversationInfo = { id:string; kind:string; title:string; profile:MemberCard|null; group_id:string|null; status:'pending'|'accepted'|'rejected'; created_by_me:boolean; can_send:boolean; muted:boolean; their_last_read_at:string|null }
export type CommunityMessage = { id:string; mine:boolean; sender:MemberCard; body:string|null; attachment_path:string|null; edited_at:string|null; created_at:string }
export type CommunityReport = { id:string;type:'post'|'comment'|'group'|'message';reason:string;snapshot:Record<string,unknown>;context:Record<string,unknown>;status:string;created_at:string }

async function call<T>(fn:string,args?:Record<string,unknown>):Promise<T> {
  const { data,error }=await supabase.rpc(fn,args)
  if(error) throw friendlyError(error)
  return data as T
}
const images=['image/jpeg','image/png','image/webp']
async function upload(file:File,kind:string) {
  if(!images.includes(file.type)) throw new Error('Please choose a JPEG, PNG or WebP image.')
  if(file.size>10*1024*1024) throw new Error('Images must be smaller than 10 MB.')
  const { data:{ user } }=await supabase.auth.getUser()
  if(!user) throw new Error('Please sign in.')
  file=await optimizeDisplayImage(file,1600)
  const ext=file.type.split('/')[1].replace('jpeg','jpg')
  const path=`${user.id}/${kind}-${crypto.randomUUID()}.${ext}`
  const { error }=await supabase.storage.from('community-media').upload(path,file,{contentType:file.type})
  if(error) throw friendlyError(error)
  return path
}
async function signed(path:string|null) {
  if(!path) return null
  const {data}=await supabase.storage.from('community-media').createSignedUrl(path,60)
  return data?.signedUrl??null
}
async function removePaths(paths:string[]) {
  if(!paths.length)return
  const {error}=await supabase.storage.from('community-media').remove(paths)
  await call<void>('community_confirm_cleanup',{_paths:paths,_deleted:!error})
  if(error) throw friendlyError(error)
}

export const communityService={
  feed:(before?:string,group?:string,saved=false)=>call<Post[]>('community_feed',{_before:before??null,_limit:20,_group:group??null,_saved:saved}),
  createPost:(body:string,audience:string,group?:string,image?:string,shared?:string,announcement=false)=>call<string>('community_create_post',{_body:body,_audience:audience,_group:group??null,_image_path:image??null,_shared:shared??null,_announcement:announcement}),
  editPost:(id:string,body:string)=>call<void>('community_edit_post',{_id:id,_body:body}),
  async deletePost(id:string){const path=await call<string|null>('community_delete_post',{_id:id});if(path)await removePaths([path])},
  react:(id:string,reaction:string|null)=>call<void>('community_react',{_post:id,_reaction:reaction}),
  save:(id:string,saved:boolean)=>call<void>('community_save_post',{_post:id,_saved:saved}),
  comments:(post:string,before?:string)=>call<Comment[]>('community_comments',{_post:post,_before:before??null,_limit:100}),
  comment:(post:string,body:string,parent?:string)=>call<string>('community_add_comment',{_post:post,_body:body,_parent:parent??null}),
  editComment:(id:string,body:string)=>call<void>('community_edit_comment',{_id:id,_body:body}),
  deleteComment:(id:string)=>call<void>('community_delete_comment',{_id:id}),
  report:(type:string,id:string,reason:string)=>call<string>('community_report',{_type:type,_id:id,_reason:reason}),
  groups:(mine=false)=>call<Group[]>('community_groups',{_mine:mine}),
  group:(id:string)=>call<Group>('community_group',{_id:id}),
  createGroup:(name:string,category:string,description:string,privacy:string)=>call<string>('community_create_group',{_name:name,_category:category,_description:description,_privacy:privacy}),
  updateGroup:(id:string,description:string,privacy:string,cover?:string)=>call<void>('community_update_group',{_id:id,_description:description,_privacy:privacy,_cover:cover??null}),
  joinGroup:(id:string)=>call<string>('community_join_group',{_id:id}),
  respondGroup:(id:string,accept:boolean)=>call<void>('community_respond_group',{_id:id,_accept:accept}),
  reviewGroupMember:(id:string,user:string,accept:boolean)=>call<void>('community_review_group_member',{_id:id,_user:user,_accept:accept}),
  inviteGroup:(id:string,user:string)=>call<void>('community_invite_group',{_id:id,_user:user}),
  leaveGroup:(id:string)=>call<void>('community_leave_group',{_id:id}),
  groupMembers:(id:string)=>call<(MemberCard&{role:string;status:string})[]>('community_group_members',{_id:id}),
  setGroupRole:(id:string,user:string,role:string)=>call<void>('community_set_group_role',{_id:id,_user:user,_role:role}),
  transferGroup:(id:string,user:string)=>call<void>('community_transfer_group',{_id:id,_to:user}),
  async deleteGroup(id:string){const paths=await call<string[]>('community_delete_group',{_id:id,_confirm:'DELETE'});await removePaths(paths)},
  groupConversation:(id:string)=>call<string>('community_group_conversation',{_group:id}),
  discover:(q='')=>call<MemberCard[]>('community_discover_members',{_q:q,_limit:40,_offset:0}),
  socialLinks:(id:string)=>call<SocialLinks>('community_social_links',{_user:id}),
  saveSocialLinks:(links:SocialLinks)=>call<SocialLinks>('community_save_social_links',{_links:links}),
  member:(id:string)=>call<MemberCard&{bio?:string|null}>('community_member',{_user:id}),
  connections:()=>call<Connection[]>('community_connections'),
  requestConnection:(id:string)=>call<string>('community_request_connection',{_user:id}),
  respondConnection:(id:string,accept:boolean)=>call<void>('community_respond_connection',{_id:id,_accept:accept}),
  removeConnection:(id:string)=>call<void>('community_remove_connection',{_id:id}),
  block:(id:string)=>call<void>('community_block',{_user:id}),
  conversations:()=>call<CommunityConversation[]>('community_conversations'),
  conversation:(id:string)=>call<ConversationInfo>('community_conversation',{_cid:id}),
  messages:(id:string,before?:string)=>call<CommunityMessage[]>('community_messages',{_cid:id,_before:before??null,_limit:50}),
  startMessage:(user:string,body:string)=>call<string>('community_start_message',{_user:user,_body:body}),
  respondMessage:(id:string,accept:boolean)=>call<void>('community_respond_message',{_cid:id,_accept:accept}),
  sendMessage:(id:string,body?:string,attachment?:string)=>call<string>('community_send_message',{_cid:id,_body:body??null,_attachment:attachment??null}),
  markRead:(id:string)=>call<void>('community_mark_read',{_cid:id}),
  mute:(id:string,muted:boolean)=>call<void>('community_mute',{_cid:id,_muted:muted}),
  unread:()=>call<number>('community_unread_total'),
  reports:(status='open')=>call<CommunityReport[]>('community_mod_reports',{_status:status}),
  resolveReport:(id:string,action:'actioned'|'dismissed',note:string)=>call<void>('community_mod_resolve',{_id:id,_action:action,_note:note}),
  postCount:()=>call<number>('community_post_count'),
  prepareAccountDeletion:()=>call<string[]>('community_prepare_account_deletion'),
  removePaths,
  uploadPost:(f:File)=>upload(f,'post'),
  uploadGroup:(f:File)=>upload(f,'group'),
  uploadMessage:(f:File)=>upload(f,'message'),
  signed,
}
