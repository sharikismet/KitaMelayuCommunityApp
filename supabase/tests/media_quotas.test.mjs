// Owner-approved beta object counts, tested through authenticated Storage RLS.
import { setup } from './harness.mjs'
const { db, as, check, finish, isErr }=await setup('media-quotas')
const A='00000000-0000-0000-0000-000000009911',B='00000000-0000-0000-0000-000000009912',ADMIN='00000000-0000-0000-0000-000000009913'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('${A}','quota-a@example.test',now(),'{"full_name":"Quota A"}'),
('${B}','quota-b@example.test',now(),'{"full_name":"Quota B"}'),
('${ADMIN}','quota-admin@example.test',now(),'{"full_name":"Quota Admin"}');
insert into user_roles(user_id,role) values('${ADMIN}','admin');`)
const one=async(sql)=>(await db.query(sql)).rows[0]
const value=async(u,sql)=>{const r=await as(u,'select '+sql+' as v');if(isErr(r))throw Error(r);return r[0].v}
const row=async(u,sql)=>{const r=await as(u,sql);if(isErr(r)||!r.length)throw Error(JSON.stringify(r));return r[0]}
const expected={'avatars':5,'matrimony-photos':6,'community-media':50,'genealogy-archive':30,'services-media':20,'community-media:events':20,'community-media:associations':30,'janazah-photos':10}
const config=(await db.query('select bucket,max_objects from media_namespace_quotas')).rows
check('all eight approved beta values configured',Object.entries(expected).every(([k,n])=>config.some(r=>r.bucket===k&&r.max_objects===n)),config)
check('no unapproved document quota imposed',config.filter(r=>['member-documents','matrimony-verification'].includes(r.bucket)).every(r=>r.max_objects===null),config)
await value(A,`matrimony_start('Quota',(current_date-interval '30 years')::date,true)`)
const pid=(await one(`select public_id from matrimony_profiles where user_id='${A}'`)).public_id
const tree=await value(A,`genealogy_create_tree('{"name":"Quota Family","self":{"given_name":"Quota","surname":"Fixture"}}'::jsonb)`)
const org=(await row(A,"insert into associations(name) values('Quota Test Society') returning id")).id
await value(ADMIN,`verify_association('${org}','approve')`)
const event=(await row(A,`insert into events(association_id,title,category,starts_at,venue) values('${org}','Quota Event','social',now()+interval '10 days','Fixture Hall') returning id`)).id
const otherEvent=(await row(A,`insert into events(association_id,title,category,starts_at,venue) values('${org}','Second Quota Event','social',now()+interval '11 days','Fixture Hall') returning id`)).id
const path=(prefix,n)=>prefix+'/'+('00000000-0000-0000-0000-'+String(n).padStart(12,'0'))+'.jpg'
const upload=(u,b,p)=>as(u,`insert into storage.objects(bucket_id,name) values('${b}','${p}')`)
const cases=[
 ['avatars',A,5],['matrimony-photos',pid,6],['community-media',A+'/posts',50],
 ['genealogy-archive',tree,30],['services-media',A+'/businesses',20],
 ['community-media','events/'+event,20],['community-media','associations/'+org+'/gallery',30],['janazah-photos',A,10],
]
for(const [bucket,prefix,cap] of cases){
  // Seed synthetic Storage metadata only, bypassing the upload path for setup.
  await db.exec(`insert into storage.objects(bucket_id,name) values ${Array.from({length:cap-1},(_,i)=>`('${bucket}','${path(prefix,i+1)}')`).join(',')}`)
  let r=await upload(A,bucket,path(prefix,cap))
  check(bucket+' '+prefix+' allows final slot',!isErr(r),r)
  r=await upload(A,bucket,path(prefix,cap+1))
  check(bucket+' '+prefix+' rejects extra object',isErr(r),r)
}
let r=await upload(A,'community-media',path('events/'+otherEvent,1))
check('another event has an independent allowance despite full community, event and organisation quotas',!isErr(r),r)
r=await upload(B,'community-media',path(B+'/posts',1))
check('another member has an independent community allowance',!isErr(r),r)
r=await upload(B,'avatars',path(A,101))
check('quota configuration does not authorize other members uploads',isErr(r),r)
r=await upload(B,'community-media',path('events/'+otherEvent,2))
check('quota configuration does not authorize unrelated event uploads',isErr(r),r)
// Simulate a completed Storage API deletion in the metadata-only harness.
await db.exec(`delete from storage.objects where bucket_id='avatars' and name='${path(A,1)}'`)
r=await upload(A,'avatars',path(A,6))
check('successful removal frees an avatar upload slot',!isErr(r),r)
r=await upload(A,'avatars',path(A,7))
check('avatar cap still applies after replacement',isErr(r),r)
r=await as(A,"update media_namespace_quotas set max_objects=1000 where bucket='avatars'")
check('ordinary members cannot raise their quota',isErr(r),r)
r=await as(null,"select * from media_namespace_quotas")
check('guests cannot read operator quota table',isErr(r),r)
finish()
