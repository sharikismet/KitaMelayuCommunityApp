import { setup } from './harness.mjs'
const {db,as,check,finish,isErr}=await setup('media-cleanup')
const A='00000000-0000-0000-0000-000000009901'
await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${A}','cleanup@example.test','{"full_name":"Cleanup Fixture"}')`)
let r=await as(A,'select media_cleanup_preview()')
check('member cannot invoke cleanup preview',isErr(r),r)
r=await as(null,'select media_cleanup_claim(25)')
check('guest cannot claim cleanup work',isErr(r),r)
const photo='11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.jpg'
await db.exec(`insert into matrimony_photos(user_id,path) values('${A}','${photo}');
insert into storage.objects(bucket_id,name) values('matrimony-photos','${photo}');
delete from matrimony_photos where path='${photo}';`)
const one=async(sql)=>(await db.query(sql)).rows[0]
r=await one(`select count(*)::int n from matrimony_photo_cleanup where path='${photo}'`)
check('deleted matrimonial photograph is durably queued',r.n===1,r)
r=await one('select media_cleanup_preview() n')
check('recent queue entry observes grace period',r.n===0,r)
await db.exec(`update matrimony_photo_cleanup set queued_at=now()-interval '1 hour' where path='${photo}'`)
await db.exec(`insert into matrimony_photos(user_id,path) values('${A}','${photo}')`)
r=await one('select media_cleanup_preview() n')
check('referenced photo is not eligible for cleanup',r.n===0,r)
await db.exec(`delete from matrimony_photos where path='${photo}'; update matrimony_photo_cleanup set queued_at=now()-interval '1 hour' where path='${photo}'`)
await db.exec('set role service_role')
const claimed=(await db.query('select * from media_cleanup_claim(25)')).rows
check('service role claims explicitly queued photo',claimed.length===1&&claimed[0].path===photo,claimed)
await db.exec('reset role')
r=await one(`select count(*)::int n from media_path_tombstones where bucket='matrimony-photos' and path='${photo}'`)
check('claim creates durable path tombstone',r.n===1,r)
let denied=false
try{await db.exec(`insert into matrimony_photos(user_id,path) values('${A}','${photo}')`)}catch(e){denied=/retired/.test(e.message)}
check('cannot attach a claimed path again before deletion',denied)
await db.exec('set role service_role')
const second=(await db.query('select * from media_cleanup_claim(25)')).rows
check('active lease prevents duplicate claim',second.length===0,second)
const args=`'matrimony-photos','${photo}','${claimed[0].token}'`
r=await one(`select media_cleanup_ready(${args}) ready`)
check('valid lease can be rechecked before removal',r.ready===true,r)
r=await one(`select media_cleanup_finish(${args}) done`)
check('cannot confirm cleanup while storage object exists',r.done===false,r)
await db.exec('reset role')
r=await one(`select confirmed_at from matrimony_photo_cleanup where path='${photo}'`)
check('failed cleanup leaves queue pending',r.confirmed_at===null,r)
await db.exec(`update media_cleanup_leases set retry_after=now()-interval '1 minute' where path='${photo}';
delete from storage.objects where bucket_id='matrimony-photos' and name='${photo}'; set role service_role;`)
const retry=(await db.query('select * from media_cleanup_claim(25)')).rows
check('failed removal can be retried after backoff',retry.length===1,retry)
r=await one(`select media_cleanup_finish('matrimony-photos','${photo}','${retry[0].token}') done`)
check('absence verified before marking cleanup complete',r.done===true,r)
await db.exec('reset role')
r=await one(`select count(*)::int n from media_path_tombstones where bucket='matrimony-photos' and path='${photo}'`)
check('tombstone remains after successful completion',r.n===1,r)
denied=false
try{await db.exec(`insert into matrimony_photos(user_id,path) values('${A}','${photo}')`)}catch(e){denied=/retired/.test(e.message)}
check('completed path cannot be attached again',denied)
const retired=A+'/messages/retired.jpg'
await db.exec(`insert into media_path_tombstones(bucket,path) values('community-media','${retired}')`)
r=await as(A,`insert into storage.objects(bucket_id,name) values('community-media','${retired}')`)
check('owner cannot reupload a tombstoned path',isErr(r),r)
r=await as(A,`insert into storage.objects(bucket_id,name) values('community-media','${A}/messages/new.jpg')`)
check('new path still permitted by original storage policy',!isErr(r),r)
r=await as(A,"update media_namespace_quotas set max_objects=1 where bucket='avatars'")
check('member cannot change upload quotas',isErr(r),r)
await db.exec("update media_namespace_quotas set max_objects=1 where bucket='avatars'")
r=await as(A,`insert into storage.objects(bucket_id,name) values('avatars','${A}/first.jpg')`)
check('upload within enabled namespace count limit succeeds',!isErr(r),r)
r=await as(A,`insert into storage.objects(bucket_id,name) values('avatars','${A}/second.jpg')`)
check('second upload over enabled limit denied',isErr(r),r)
await db.exec("update media_namespace_quotas set max_objects=null where bucket='avatars'")
r=await as(A,`insert into storage.objects(bucket_id,name) values('avatars','${A}/second.jpg')`)
check('unset quota does not impose an additional limit',!isErr(r),r)
await db.exec(`insert into community_reports(reporter_id,target_type,target_id,reason,snapshot)
values('${A}','message','11111111-1111-1111-1111-111111111111','QA safety report',jsonb_build_object('body','reported text','attachment_path','${retired}'))`)
r=await one("select snapshot from community_reports where reason='QA safety report'")
check('report remains available without retired media path',r.snapshot.body==='reported text'&&!('attachment_path' in r.snapshot),r)
finish()
