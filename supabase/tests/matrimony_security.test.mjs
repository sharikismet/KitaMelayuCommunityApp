// Full-schema matrimonial security regression tests, using fictional accounts.
import { setup } from './harness.mjs'
const {db,as,check,finish,isErr}=await setup('matrimony-security')
const A='00000000-0000-0000-0000-000000009501',B='00000000-0000-0000-0000-000000009502',M='00000000-0000-0000-0000-000000009503',ADMIN='00000000-0000-0000-0000-000000009504'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('${A}','a@example.test',now(),'{"full_name":"Test A"}'),
('${B}','b@example.test',now(),'{"full_name":"Test B"}'),
('${M}','mod@example.test',now(),'{"full_name":"Reviewer"}'),
('${ADMIN}','admin@example.test',now(),'{"full_name":"Admin"}');
insert into user_roles(user_id,role) values('${M}','moderator'),('${ADMIN}','admin');`)
const one=async(sql)=>(await db.query(sql)).rows[0]
const v=async(u,sql)=>{const r=await as(u,`select ${sql} v`);return isErr(r)?r:r[0]?.v}
const j=o=>`'${JSON.stringify(o).replaceAll("'","''")}'::jsonb`
const answers={timeline:'1_2y',reasons:['family','companionship'],v_trust:5,v_respect:5,children:'want',family_involvement:'moderate',smoking:'non_smoker',hobbies:['reading','cooking'],social:'balanced',travel:'occasional',living:'near_family',conflict:'talk_soon'}
for(const [u,name,gender,seek] of [[A,'Amira','female','male'],[B,'Bilal','male','female']]){
  await as(u,`select matrimony_start('${name}',(current_date-interval '30 years')::date,true)`)
  await as(u,`select matrimony_save_profile(${j({gender,country:'Sri Lanka',district:'Colombo',marital_status:'never_married',education:'bachelors',about:'Fictional profile for security regression.'})})`)
  await as(u,`select matrimony_save_preferences(${j({gender:seek,age_min:20,age_max:45})})`)
  await as(u,`select matrimony_save_answers(${j(answers)})`)
  await as(u,'select matrimony_submit_for_review()')
  const {public_id:pid}=await one(`select public_id from matrimony_profiles where user_id='${u}'`)
  await as(M,`select matrimony_mod_record_in_person('${pid}',true,true,'Test fixture: original identity checked')`)
  await as(M,`select matrimony_mod_review_profile('${pid}','approve','')`)
  await as(u,'select matrimony_activate()')
  const r=await as(u,'select matrimony_set_visibility(true)')
  check('fictional profile is approved, activated and visible: '+name,!isErr(r),r)
}
const {public_id:PA}=await one(`select public_id from matrimony_profiles where user_id='${A}'`)
const {public_id:PB}=await one(`select public_id from matrimony_profiles where user_id='${B}'`)
let r=await one(`select matrimony_pair_eligible('${A}','${B}') eligible`)
check('approved pair remains mutually eligible',r.eligible===true,r)
const interest=await v(B,`matrimony_send_interest('${PA}')`)
const intro=await v(A,`matrimony_respond_interest('${interest}',true)`)
const {id:cid}=await one(`select id from conversations where introduction_id='${intro}'`)
const photo=PA+'/11111111-1111-1111-1111-111111111111.jpg'
await as(A,`insert into storage.objects(bucket_id,name) values('matrimony-photos','${photo}')`)
await as(A,`select matrimony_add_photo('${photo}')`)
await as(A,`select matrimony_share_photos('${intro}',true)`)
r=await as(B,`select name from storage.objects where name='${photo}'`)
check('eligible introduced member can read explicitly shared photo',!isErr(r)&&r.length===1,r)
await as(A,`select matrimony_save_profile('{"about":"Updated material profile for re-review."}'::jsonb)`)
r=await one(`select review_status,matrimony_is_open(p) open from matrimony_profiles p where user_id='${A}'`)
check('pending material re-review excludes a profile from discovery',r.review_status==='pending'&&r.open===false,r)
r=await one(`select matrimony_pair_eligible('${A}','${B}') eligible`)
check('pending profile cannot form new eligible match',r.eligible===false,r)
r=await v(B,`matrimony_conversation('${cid}')`)
check('previously approved pending re-review preserves eligible existing conversation',r.can_send===true,r)
await as(M,`select matrimony_mod_review_profile('${PA}','approve','')`)
r=await as(ADMIN,`select admin_restrict_member('${B}','suspend','QA test restriction',null,'SUSPEND')`)
check('platform administrator suspends participant',!isErr(r),r)
r=await as(B,`select name from storage.objects where name='${photo}'`)
check('suspended viewer loses access to shared photo',!isErr(r)&&r.length===0,r)
r=await as(B,`select matrimony_discover('{}'::jsonb,12,0)`)
check('suspended member cannot discover matches',isErr(r),r)
r=await as(A,`select matrimony_send_message('${cid}','Test message')`)
check('active participant cannot send to suspended participant',isErr(r),r)
r=await as(B,`select matrimony_send_message('${cid}','Test message')`)
check('suspended participant cannot send messages',isErr(r),r)
r=await v(A,`matrimony_conversation('${cid}')`)
check('conversation header reflects unavailable participant',r.can_send===false,r)
r=await as(ADMIN,`select admin_restrict_member('${B}','reinstate','QA restriction lifted',null,'REINSTATE')`)
check('participant restored',!isErr(r),r)
r=await as(B,`select name from storage.objects where name='${photo}'`)
check('reinstatement restores existing photo permission',!isErr(r)&&r.length===1,r)
await as(A,`select matrimony_share_photos('${intro}',false)`)
r=await as(B,`select name from storage.objects where name='${photo}'`)
check('owner withdrawal denies further photo access',!isErr(r)&&r.length===0,r)
const doc=PB+'/22222222-2222-2222-2222-222222222222.jpg'
r=await as(B,`insert into storage.objects(bucket_id,name) values('matrimony-verification','${doc}')`)
check('identity document uploads remain disabled',isErr(r),r)
await db.exec(`insert into storage.objects(bucket_id,name) values('matrimony-verification','${doc}');
insert into matrimony_document_cleanup(path,user_id) values('${doc}','${B}');`)
r=await as(M,`select name from storage.objects where name='${doc}'`)
check('moderator cannot read legacy queued document',!isErr(r)&&r.length===0,r)
r=await as(ADMIN,`select name from storage.objects where name='${doc}'`)
check('administrator cannot read legacy queued document',!isErr(r)&&r.length===0,r)
const custom=await v(A,`matrimony_save_answers(${j({hobbies:['reading'],custom_hobbies:'  Pottery, cycling  ',custom_timeline:'After graduation',custom_v_trust:'not allowed',custom_unknown:'not allowed'})})`)
check('private custom interest and ordinal note persist with canonical answer',custom.custom_hobbies==='Pottery, cycling'&&custom.custom_timeline==='After graduation'&&custom.hobbies.includes('reading'),custom)
check('unknown and scale custom keys are discarded',!('custom_unknown' in custom)&&!('custom_v_trust' in custom),custom)
let row=await one(`select matrimony_shared_answers(p) shared,matrimony_compat(p.answers,p.answers-'custom_hobbies'-'custom_timeline')=matrimony_compat(p.answers-'custom_hobbies'-'custom_timeline',p.answers-'custom_hobbies'-'custom_timeline') same from matrimony_profiles p where user_id='${A}'`)
check('custom notes excluded from shared answers and compatibility calculation',!('custom_hobbies' in row.shared)&&row.same===true,row)
r=await as(B,`select answers from matrimony_profiles where user_id='${A}'`)
check('another member cannot read private custom notes directly',!isErr(r)&&r.length===0,r)
const trimmed=await v(A,`matrimony_save_answers(${j({custom_hobbies:'x'.repeat(300)})})`)
check('server bounds custom note length',trimmed.custom_hobbies.length===240,trimmed)
const cleared=await v(A,`matrimony_save_answers(${j({custom_hobbies:null})})`)
check('custom note can be cleared without changing structured answer',!('custom_hobbies' in cleared)&&cleared.hobbies.includes('reading'),cleared)
finish()
