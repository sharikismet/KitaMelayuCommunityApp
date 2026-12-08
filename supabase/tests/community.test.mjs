// Phase 6 community authorization and lifecycle tests.
import { setup } from './harness.mjs'
const { db, as, check, finish, isErr } = await setup('community')

const A='00000000-0000-0000-0000-000000001001', B='00000000-0000-0000-0000-000000001002'
const C='00000000-0000-0000-0000-000000001003', M='00000000-0000-0000-0000-000000001004'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('${A}','a@x.test',now(),'{"full_name":"Aisha Member"}'),('${B}','b@x.test',now(),'{"full_name":"Bilal Friend"}'),
('${C}','c@x.test',now(),'{"full_name":"Citra Private"}'),('${M}','m@x.test',now(),'{"full_name":"Mariam Moderator"}');
insert into user_roles(user_id,role) values('${M}','moderator') on conflict do nothing;
update profiles set is_public=false where id='${C}';`)
let r

r=await as(null,`select community_feed()`); check('guests cannot read the member feed',isErr(r),r)
r=await as(A,`select * from posts`); check('social tables are function-only',isErr(r),r)
r=await as(A,`select community_create_post('Salaam community','members') id`)
const memberPost=r[0].id; check('member creates member-only post',!!memberPost,r)
r=await as(B,`select community_create_post('Connections only','connections') id`)
const connectionPost=r[0].id; check('member creates connection-only post',!!connectionPost,r)
r=await as(A,`select community_feed()`); check('member feed initially hides non-connection post',r.length===1&&r[0].community_feed.id===memberPost,r)
r=await as(A,`select community_request_connection('${B}') id`)
const connection=r[0].id; check('connection request created',!!connection,r)
r=await as(A,`select community_respond_connection('${connection}',true)`); check('sender cannot accept own request',isErr(r),r)
r=await as(B,`select community_respond_connection('${connection}',true)`); check('recipient accepts request',!isErr(r),r)
r=await as(A,`select community_feed()`); check('connections-only post visible after consent',r.some(x=>x.community_feed.id===connectionPost),r)
r=await as(A,`select community_react('${connectionPost}','support')`); check('connection reacts',!isErr(r),r)
r=await as(A,`select community_add_comment('${connectionPost}','Wonderful news') id`)
const comment=r[0].id; check('connection comments',!!comment,r)
r=await as(A,`select community_comments('${connectionPost}')`); check('comments returned to authorised audience',r.length===1&&r[0].community_comments.id===comment,r)
r=await as(C,`select community_comments('${connectionPost}')`); check('non-connection cannot read comments',isErr(r),r)
r=await as(A,`select community_save_post('${connectionPost}',true)`); check('post can be saved',!isErr(r),r)
r=await as(A,`select community_feed(null,20,null,true)`); check('saved feed returns saved post',r.length===1&&r[0].community_feed.id===connectionPost,r)

r=await as(A,`select community_create_group('Colombo Sports','sports','Community sport','private') id`)
const group=r[0].id; check('group created',!!group,r)
r=await as(B,`select community_join_group('${group}') status`); check('private group creates pending request',r[0].status==='pending',r)
r=await as(B,`select community_create_post('No access','group','${group}')`); check('pending member cannot post',isErr(r),r)
r=await as(A,`select community_respond_group('${group}',true)`); check('manager accepts membership request',!isErr(r),r)
r=await as(B,`select community_create_post('Training Saturday','group','${group}') id`)
const groupPost=r[0].id; check('active member posts to group',!!groupPost,r)
r=await as(C,`select community_feed(null,20,'${group}',false)`); check('outsider cannot read private group feed',r.length===0,r)
r=await as(A,`select community_set_group_role('${group}','${B}','moderator')`); check('owner grants group-only moderator role',!isErr(r),r)
r=await db.query(`select count(*)::int n from user_roles where user_id='${B}' and role='moderator'`)
check('group role grants no platform moderator privilege',r.rows[0].n===0,r.rows)
r=await as(B,`select community_create_post('Official update','group','${group}',null,null,true)`); check('group moderator publishes announcement',!isErr(r),r)
r=await as(B,`select community_delete_group('${group}','DELETE')`); check('non-owner cannot delete group',isErr(r),r)
r=await as(A,`select community_leave_group('${group}')`); check('owner cannot leave without transfer',isErr(r),r)

r=await as(A,`select community_start_message('${C}','Hello, may we connect?') id`)
check('private profile cannot receive a new message request',isErr(r),r)
r=await as(A,`select community_start_message('${B}','Salaam Bilal') id`)
const direct=r[0].id; check('connections open an accepted direct conversation',!!direct,r)
r=await as(A,`select set_conversation_typing('${direct}','${A}',true)`);check('accepted member sets ephemeral typing',!isErr(r),r)
r=await as(B,`select get_conversation_typing('${direct}','${B}') typing`);check('recipient sees other typing',r[0]?.typing===true,r)
r=await as(A,`select get_conversation_typing('${direct}','${A}') typing`);check('own typing not shown',r[0]?.typing===false,r)
r=await as(C,`select get_conversation_typing('${direct}','${C}')`);check('outsider cannot see typing',isErr(r),r)
r=await as(C,`select set_conversation_typing('${direct}','${A}',true)`);check('outsider cannot spoof member',isErr(r),r)
r=await as(B,`select * from conversation_typing`);check('typing table is not directly readable',isErr(r),r)
await db.exec(`update conversation_typing set expires_at=now()-interval '1 second' where conversation_id='${direct}'`)
r=await as(B,`select get_conversation_typing('${direct}','${B}') typing`);check('typing expires automatically',r[0]?.typing===false,r)
r=await as(A,`select community_send_message('${direct}','How are you?')`); check('accepted direct message sends',!isErr(r),r)
r=await as(C,`select community_messages('${direct}')`); check('outsider cannot read direct conversation',isErr(r),r)
r=await as(B,`select community_messages('${direct}')`); check('recipient reads message history',r.length===2,r)
r=await as(B,`select community_group_conversation('${group}') id`)
const gc=r[0].id; check('group member opens group conversation',!!gc,r)
r=await as(C,`select community_messages('${gc}')`); check('group outsider cannot read conversation',isErr(r),r)
r=await as(A,`select community_start_message('${M}','Please accept this request') id`)
const requestChat=r[0].id; check('non-connection creates a pending message request',!!requestChat,r)
r=await as(A,`select set_conversation_typing('${requestChat}','${A}',true)`);check('pending request cannot signal typing',isErr(r),r)
r=await as(A,`select community_send_message('${requestChat}','Second message')`); check('requester cannot message freely before consent',isErr(r),r)
r=await as(M,`select community_respond_message('${requestChat}',true)`); check('recipient accepts message request',!isErr(r),r)
r=await as(A,`select community_send_message('${requestChat}','Thank you')`); check('unrestricted messaging opens after recipient consent',!isErr(r),r)
r=await as(A,`select community_remove_connection('${connection}')`); check('either member can remove an accepted connection',!isErr(r),r)
r=await as(A,`select community_block('${B}')`); check('member blocks connection',!isErr(r),r)
r=await as(B,`select get_conversation_typing('${direct}','${B}')`);check('blocked member cannot read typing',isErr(r),r)
r=await as(B,`select community_send_message('${direct}','Blocked?')`); check('blocking prevents direct messaging backend-side',isErr(r),r)
r=await as(A,`select community_feed()`); check('blocking hides blocked member posts',!r.some(x=>x.community_feed.id===connectionPost),r)

r=await as(A,`select community_report('post','${memberPost}','This needs review') id`)
const report=r[0].id; check('member reports visible post',!!report,r)
r=await as(B,`select community_mod_reports()`); check('ordinary member cannot open moderation queue',isErr(r),r)
r=await as(M,`select community_mod_reports()`); check('moderator sees reported snapshot',r.length===1&&r[0].community_mod_reports.snapshot.body==='Salaam community',r)
r=await as(M,`select * from messages`); check('moderator cannot browse private messages',isErr(r),r)
r=await as(M,`select community_mod_resolve('${report}','dismissed','No violation')`); check('moderator resolves report with audit note',!isErr(r),r)

r=await as(A,`select community_post_count() n`); check('own post count is function-backed',r[0].n===1,r)
r=await as(A,`select community_delete_post('${memberPost}') path`); check('author deletes own post',!isErr(r),r)
r=await as(B,`select community_edit_comment('${comment}','tamper')`); check('other member cannot edit comment',isErr(r),r)
r=await as(A,`select community_edit_comment('${comment}','Edited comment')`); check('comment author edits own contribution',!isErr(r),r)
r=await as(B,`select community_leave_group('${group}')`); check('ordinary member leaves group',!isErr(r),r)
r=await db.query(`select count(*)::int n from conversation_members where conversation_id='${gc}' and user_id='${B}'`)
check('leaving removes group-chat access and notification membership',r.rows[0].n===0,r.rows)

 // Latest-schema security regression checks. Fictional users and media only.
 const photo=A+'/messages/qa.jpg'
 await db.exec(`insert into storage.objects(bucket_id,name) values('community-media','${photo}'); insert into messages(conversation_id,sender_id,body,attachment_path) values('${direct}','${A}','Fixture attachment','${photo}');`)
 r=await as(B,`select name from storage.objects where bucket_id='community-media' and name='${photo}'`)
 check('blocked direct recipient cannot read old attachment',!isErr(r)&&r.length===0,r)
 r=await as(C,`select community_can_read_media('${photo}','${A}') allowed`)
 check('storage helper cannot probe another user permission',!isErr(r)&&r[0].allowed===false,r)
 r=await as(C,`select community_can_delete_media('${photo}','${A}') allowed`)
 check('delete helper cannot impersonate another user',!isErr(r)&&r[0].allowed===false,r)
 const reject=(await as(B,`select community_start_message('${M}','Consent request') id`))[0].id
 r=await as(M,`select community_respond_message('${reject}',false)`)
 check('recipient declines a direct message request',!isErr(r),r)
 const newConnection=(await as(B,`select community_request_connection('${M}') id`))[0].id
 await as(M,`select community_respond_connection('${newConnection}',true)`)
 r=await as(B,`select community_start_message('${M}','Bypass rejected request')`)
 check('later connection cannot bypass explicitly rejected direct conversation',isErr(r),r)
 const inviteOnly=(await as(A,`select community_create_group('Hidden QA group','sports','Invitation only','invitation') id`))[0].id
 r=await as(C,`select community_report('group','${inviteOnly}','Report an inaccessible group')`)
 check('outsider cannot report inaccessible invitation-only group',isErr(r),r)
 await db.exec(`insert into community_file_cleanup(path,queued_by,reason) values('${photo}','${A}','QA cleanup');`)
 r=await as(A,`select community_confirm_cleanup(array['${photo}'],true)`)
 const pending=(await db.query(`select confirmed_at from community_file_cleanup where path='${photo}'`)).rows[0]
 check('existing object cannot be falsely marked deleted',!isErr(r)&&pending.confirmed_at===null,r)
 await db.exec(`delete from storage.objects where bucket_id='community-media' and name='${photo}'`)
 await as(A,`select community_confirm_cleanup(array['${photo}'],true)`)
 const done=(await db.query(`select confirmed_at from community_file_cleanup where path='${photo}'`)).rows[0]
 check('missing storage object can be confirmed deleted',done.confirmed_at!==null,done)

finish()
