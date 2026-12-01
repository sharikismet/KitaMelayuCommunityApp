// Phase 7 central administration authorization and lifecycle tests.
import { setup } from './harness.mjs'
// Phase 7 regression baseline. Phase 8 registry changes are covered by services.test.mjs.
const {db,as,check,finish,isErr}=await setup('admin',{until:'0010'})
const A='00000000-0000-0000-0000-000000001201',B='00000000-0000-0000-0000-000000001202'
const M='00000000-0000-0000-0000-000000001203',V='00000000-0000-0000-0000-000000001204'
const U='00000000-0000-0000-0000-000000001205',W='00000000-0000-0000-0000-000000001206'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('${A}','admin@test',now(),'{"full_name":"Admin Aisha"}'),('${B}','admin2@test',now(),'{"full_name":"Admin Bilal"}'),
('${M}','mod@test',now(),'{"full_name":"Moderator Mariam"}'),('${V}','rep@test',now(),'{"full_name":"Representative Vina"}'),
('${U}','member@test',null,'{"full_name":"Member Umar"}'),('${W}','writer@test',now(),'{"full_name":"Writer Wafa"}');
insert into user_roles(user_id,role) values('${A}','admin'),('${B}','admin'),('${M}','moderator'),('${V}','verified_rep') on conflict do nothing;`)
let r

r=await as(null,`select admin_overview()`);check('guest cannot access administration statistics',isErr(r),r)
r=await as(U,`select admin_overview()`);check('ordinary member cannot access administration statistics',isErr(r),r)
r=await as(V,`select admin_overview() v`);check('verified representative can read aggregate staff overview',!isErr(r)&&r[0].v.stats.members===6,r)
r=await as(M,`select admin_overview() v`);check('moderator can read aggregate staff overview',!isErr(r)&&r[0].v.stats.verified_accounts===5,r)
r=await as(M,`select admin_members()`);check('moderator cannot search member accounts',isErr(r),r)
r=await as(A,`select admin_members('Member','all','all',null,30)`);check('administrator can search paginated member accounts',r.length===1&&r[0].admin_members.email==='member@test',r)
r=await as(A,`select admin_member('${U}') v`);check('member detail exposes appropriate account metadata only',r[0].v.email==='member@test'&&!('password' in r[0].v)&&!('token' in r[0].v),r)
r=await as(A,`select * from messages`);check('administrator cannot browse private messages',isErr(r),r)
r=await as(A,`select * from persons`);check('administrator cannot browse private genealogy records',isErr(r),r)
r=await as(A,`select * from matrimony_verification_requests`);check('administrator cannot browse verification documents directly',isErr(r),r)

r=await as(M,`select admin_set_role('${U}','admin',true,'Escalate role','GRANT')`);check('moderator cannot assign platform roles',isErr(r),r)
r=await as(A,`select admin_set_role('${U}','moderator',true,'Trusted community reviewer','bad')`);check('role action requires explicit confirmation',isErr(r),r)
r=await as(A,`select admin_set_role('${U}','moderator',true,'Trusted community reviewer','GRANT')`);check('administrator grants platform role with reason',!isErr(r),r)
r=await as(A,`select admin_set_role('${U}','moderator',false,'Review assignment ended','REVOKE')`);check('administrator revokes platform role with reason',!isErr(r),r)
r=await as(A,`select set_user_role('${A}','admin',false)`);check('administrator cannot remove own final-capable role',isErr(r),r)
r=await as(A,`select set_user_role('${B}','admin',false)`);check('administrator may revoke another admin while one active admin remains',!isErr(r),r)
r=await as(A,`select count(*)::int n from audit_logs where target='${U}' and action='admin.role_reason'`);check('documented role reasons are audited',r[0].n===2,r)

r=await as(W,`select community_create_post('Visible post','members') id`);const post=r[0].id;check('fixture member writes before restriction',!!post,r)
r=await as(A,`select admin_restrict_member('${U}','suspend','Repeated abusive activity',null,'SUSPEND')`);check('administrator suspends account with reason',!isErr(r),r)
r=await as(U,`select community_create_post('Blocked write','members')`);check('suspension blocks social writes backend-side',isErr(r),r)
r=await as(U,`select community_request_connection('${W}')`);check('suspension blocks connection actions backend-side',isErr(r),r)
r=await as(U,`select community_report('post','${post}','Safety concern remains reportable')`);check('suspended member retains safety reporting access',!isErr(r),r)
r=await as(U,`update user_settings set read_receipts=false where user_id='${U}' returning user_id`);check('suspended member retains privacy-setting access',Array.isArray(r)&&r.length===1,r)
r=await as(A,`select admin_restrict_member('${U}','reinstate','Review complete and access restored',null,'REINSTATE')`);check('administrator reinstates account with documented reason',!isErr(r),r)
r=await as(U,`select community_create_post('Access restored','members')`);check('reinstated account can write again',!isErr(r),r)
r=await as(A,`select admin_restrict_member('${A}','suspend','self action',null,'SUSPEND')`);check('administrator cannot silently restrict own account',isErr(r),r)

r=await as(M,`select admin_set_module('community','maintenance',true,'Maintenance test','UPDATE')`);check('moderator cannot change module availability',isErr(r),r)
r=await as(A,`select admin_set_module('community','maintenance',true,'Scheduled maintenance window','UPDATE')`);check('administrator places module into maintenance',!isErr(r),r)
r=await as(W,`select community_create_post('Maintenance bypass','members')`);check('maintenance status blocks ordinary backend writes',isErr(r),r)
r=await as(W,`select community_report('post','${post}','Reporting remains available in maintenance')`);check('safety reporting remains available during maintenance',!isErr(r),r)
r=await as(A,`select admin_set_module('businesses','enabled',true,'Not implemented yet','UPDATE')`);check('future module cannot be enabled before implementation',isErr(r),r)
r=await as(A,`select admin_set_module('community','enabled',true,'Maintenance completed safely','UPDATE')`);check('administrator restores module availability',!isErr(r),r)
r=await as(W,`select community_create_post('Module restored','members')`);check('restored module accepts writes',!isErr(r),r)

r=await as(U,`select admin_save_announcement(null,'{"title":"Members notice","body":"Important community update","kind":"important","audience":"members","persistent_notification":true}'::jsonb)`);check('member cannot create platform announcement',isErr(r),r)
r=await as(A,`select admin_save_announcement(null,'{"title":"Members notice","body":"Important community update","kind":"important","audience":"members","persistent_notification":true}'::jsonb) id`)
const announcement=r[0].id;check('administrator creates announcement draft',!!announcement,r)
r=await as(A,`select admin_publish_announcement('${announcement}',true,'Approved community update')`);check('administrator publishes announcement with reason',!isErr(r),r)
r=await as(W,`select platform_announcements_active()`);check('member reads real published announcement',r.length===1&&r[0].platform_announcements_active.title==='Members notice',r)
r=await db.query(`select count(*)::int n from notifications where kind='platform_announcement'`);check('persistent announcement creates member notifications',r.rows[0].n===6,r.rows)

r=await as(M,`select admin_audit()`);check('moderator cannot read sensitive platform audit log',isErr(r),r)
r=await as(A,`select admin_audit('Maintenance','',null,50)`);check('administrator searches paginated immutable audit history',Array.isArray(r)&&r.length>=1,r)
r=await as(A,`delete from audit_logs`);check('administrator cannot erase audit history through API role',isErr(r),r)
r=await as(A,`select admin_health() v`);check('administrator reads reliable health and cleanup summary',r[0].v.database==='available'&&r[0].v.matrimony_document_uploads===false,r)
r=await as(A,`select matrimony_set_document_uploads(true)`);check('identity document uploads cannot be enabled without deletion infrastructure',isErr(r),r)
r=await as(A,`select admin_set_setting('app_version','"9.9"'::jsonb,'tamper version')`);check('read-only application version cannot be changed',isErr(r),r)
r=await as(A,`select admin_moderation_summary()`);check('central moderation summary returns module queues without private records',Array.isArray(r)&&r.length===6,r)

finish()
