import { setup } from './harness.mjs'
const {db,as,check,finish,isErr}=await setup('security-hardening')
const A='00000000-0000-0000-0000-000000009001',B='00000000-0000-0000-0000-000000009002',M='00000000-0000-0000-0000-000000009003',V='00000000-0000-0000-0000-000000009004',U='00000000-0000-0000-0000-000000009005'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('${A}','admin-a@example.test',now(),'{"full_name":"Admin A"}'),('${B}','admin-b@example.test',now(),'{"full_name":"Admin B"}'),
('${M}','mod@example.test',now(),'{"full_name":"Moderator"}'),('${V}','rep@example.test',now(),'{"full_name":"Representative"}'),
('${U}','member@example.test',now(),'{"full_name":"Member"}');
insert into user_roles(user_id,role) values ('${A}','admin'),('${B}','admin'),('${M}','moderator'),('${V}','verified_rep');`)
for(const [id,role] of [[B,'admin'],[M,'moderator'],[V,'verified_rep']]){
  let r=await as(id,'select admin_overview()');check(role+' initially has staff overview',!isErr(r),r)
  r=await as(A,`select admin_restrict_member('${id}','suspend','QA restriction',null,'SUSPEND')`);check(role+' suspension succeeds',!isErr(r),r)
  r=await as(id,`select has_role('${role}') elevated,has_role('member') member`);check(role+' elevated role inactive; member rights retained',!isErr(r)&&r[0].elevated===false&&r[0].member===true,r)
  r=await as(id,'select admin_overview()');check(role+' cannot read admin overview while suspended',isErr(r),r)
  r=await as(id,'select services_mod_queue()');check(role+' cannot access service moderation while suspended',isErr(r),r)
  r=await as(id,`update user_settings set read_receipts=false where user_id='${id}' returning user_id`);check(role+' retains own privacy settings',!isErr(r)&&r.length===1,r)
  if(role==='admin'){
    r=await as(id,`select admin_set_role('${U}','admin',true,'QA test grant','GRANT')`);check('suspended admin cannot grant roles',isErr(r),r)
    r=await as(id,`select set_user_role('${U}','admin',true)`);check('suspended admin cannot use legacy role RPC',isErr(r),r)
    r=await as(id,'select admin_members()');check('suspended admin cannot read members',isErr(r),r)
  }
  r=await as(A,`select admin_restrict_member('${id}','reinstate','QA restriction lifted',null,'REINSTATE')`);check(role+' reinstatement succeeds',!isErr(r),r)
  r=await as(id,'select admin_overview()');check(role+' restored overview after reinstatement',!isErr(r),r)
}
/* Final-admin and documented role management checks, against the latest schema. */
let r=await as(A,`select set_user_role('${U}','moderator',true)`)
check('active administrator cannot use legacy direct role RPC',isErr(r),r)
r=await as(A,`select admin_set_role('${U}','moderator',true,'QA role grant',null)`)
check('role grant rejects null confirmation',isErr(r),r)
r=await as(A,`select admin_set_role('${U}','moderator',true,'QA role grant','GRANT')`)
check('documented role grant succeeds through admin RPC',!isErr(r),r)
r=await as(U,`select has_role('moderator') active`)
check('documented grant is effective',!isErr(r)&&r[0].active===true,r)
r=await as(A,`select admin_set_role('${U}','moderator',false,'QA role revoked','REVOKE')`)
check('documented role revocation succeeds',!isErr(r),r)
r=await as(A,`select admin_restrict_member('${B}','suspend','QA final-admin restriction',null,null)`)
check('restriction rejects null confirmation',isErr(r),r)
r=await as(A,`select admin_restrict_member('${B}','suspend','QA final-admin restriction',null,'SUSPEND')`)
check('second admin can be suspended',!isErr(r),r)
r=await as(A,'select account_deletion_check() blocker')
check('last active admin gets deletion warning before cleanup',!isErr(r)&&/final active administrator/.test(r[0].blocker),r)
r=await as(A,'select delete_my_account()')
check('last active admin cannot delete account via RPC',isErr(r)&&/final active administrator/.test(r),r)
r=await db.query(`select count(*)::int n from auth.users where id='${A}'`)
check('blocked deletion leaves administrator account intact',r.rows[0].n===1,r.rows)
r=await as(A,`select admin_restrict_member('${B}','reinstate','QA final-admin restoration',null,'REINSTATE')`)
check('second admin can be restored',!isErr(r),r)
r=await as(A,'select account_deletion_check() blocker')
check('admin deletion precheck permits deletion with another active admin',!isErr(r)&&r[0].blocker===null,r)
// Hosted Storage records ownership independently of path names.
const ownedPath=U+'/account-deletion-fixture.jpg'
await db.exec(`insert into storage.objects(bucket_id,name,owner_id) values('avatars','${ownedPath}','${U}')`)
r=await as(U,'select account_deletion_check() blocker')
check('owned Storage file blocks deletion before any cleanup',!isErr(r)&&/owns stored files/.test(r[0].blocker),r)
r=await as(U,`select delete_my_account_confirmed('${U}')`)
check('confirmed deletion cannot bypass owned Storage guard',isErr(r)&&/owns stored files/.test(r),r)
r=await db.query(`select (select count(*)::int from auth.users where id='${U}') users,(select count(*)::int from storage.objects where name='${ownedPath}') files`)
check('blocked deletion preserves account and storage metadata',r.rows[0].users===1&&r.rows[0].files===1,r.rows)
r=await as(B,`select delete_my_account_confirmed('${U}')`)
check('confirmed deletion rejects another expected identity',isErr(r)&&/Account changed/.test(r),r)
r=await as(null,`select delete_my_account_confirmed('${U}')`)
check('guest cannot invoke confirmed deletion',isErr(r),r)
// Isolated metadata simulation only; actual removal must use Storage API.
await db.exec(`delete from storage.objects where name='${ownedPath}'`)
r=await as(U,'select account_deletion_check() blocker')
check('preflight permits retry after owned files are resolved',!isErr(r)&&r[0].blocker===null,r)
const entry='10000000-0000-0000-0000-000000009001'
const mediaA=U+'/businesses/own.jpg',mediaB=B+'/businesses/contributed.jpg'
await db.exec(`insert into service_entries(id,module,kind,title,summary,owner_id)
values('${entry}','businesses','business','QA listing','A fictional directory listing','${U}');
insert into service_media(entry_id,path,uploaded_by) values
('${entry}','${mediaA}','${U}'),('${entry}','${mediaB}','${B}');`)
r=await as(U,`select delete_my_account_confirmed('${U}')`)
check('ordinary member account deletion succeeds with service listing',!isErr(r),r)
r=await db.query(`select count(*)::int n from service_media_cleanup where path in ('${mediaA}','${mediaB}') and confirmed_at is null`)
check('both uploader and contributor media remain queued after cascade',r.rows[0].n===2,r.rows)
r=await db.query(`select count(*)::int n from auth.users where id='${B}'`)
check('other contributor account is preserved',r.rows[0].n===1,r.rows)
r=await as(A,'select delete_my_account()')
check('administrator can delete account when another active admin exists',!isErr(r),r)
r=await as(B,'select admin_overview()')
check('remaining administrator retains access',!isErr(r),r)

const restricted='00000000-0000-0000-0000-000000009099'
const rp=restricted+'/privacy-avatar.jpg',rd=restricted+'/privacy-detached.jpg'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values('${restricted}','restricted@example.test',now(),'{"full_name":"Restricted fixture"}');
insert into storage.objects(bucket_id,name,owner_id) values('avatars','${rp}','${restricted}'),('avatars','${rd}','${restricted}');
update profiles set avatar_path='${rp}' where id='${restricted}';`)
r=await as(B,`select admin_restrict_member('${restricted}','suspend','QA privacy fixture',null,'SUSPEND')`)
check('fixture account is suspended',!isErr(r),r)
r=await as(restricted,`select queue_my_account_detached_uploads('${restricted}','QUEUE DETACHED FILES') n`)
check('restricted member can queue own unused avatar for privacy cleanup',r[0]?.n===1,r)
r=await as(restricted,`select detach_my_account_avatar('${restricted}','REMOVE PROFILE PHOTO') d`)
check('restricted member can detach own profile photo for privacy cleanup',r[0]?.d===true,r)
r=await as(restricted,`select delete_my_account_confirmed('${restricted}')`)
check('restricted account still cannot delete while owned files remain',isErr(r)&&/owns stored files/.test(r),r)
r=await db.query(`select count(*)::int n from storage.objects where name in ('${rp}','${rd}')`)
check('privacy preparation never removes stored object metadata',r.rows[0].n===2,r.rows)
// Isolated metadata simulation only.
await db.exec(`delete from storage.objects where name in ('${rp}','${rd}')`)
r=await as(restricted,`select delete_my_account_confirmed('${restricted}')`)
check('restricted member can delete after owned media resolved',!isErr(r),r)
r=await as(restricted,`select media_upload_allowed('avatars','${restricted}/stale.jpg') allowed`)
check('deleted account token cannot authorize managed upload',r[0]?.allowed===false,r)
r=await as(restricted,`insert into storage.objects(bucket_id,name) values('avatars','${restricted}/stale.jpg')`)
check('stale deleted account token cannot insert Storage metadata',isErr(r),r)
r=await as(restricted,`select delete_my_account_confirmed('${restricted}')`)
check('deleted account cannot repeat destructive RPC',isErr(r),r)
finish()
