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
finish()
