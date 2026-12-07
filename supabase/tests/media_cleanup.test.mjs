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
const avatar=A+'/old-avatar.jpg',fresh=A+'/new-avatar.jpg'
await db.exec(`insert into storage.objects(bucket_id,name) values('avatars','${avatar}'),('avatars','${fresh}');
update profiles set avatar_path='${avatar}' where id='${A}';
update profiles set avatar_path='${fresh}' where id='${A}';`)
r=await one(`select count(*)::int n from detached_display_media_cleanup where bucket='avatars' and path='${avatar}' and confirmed_at is null`)
check('avatar replacement durably queues previous path',r.n===1,r)
r=await as(A,'select * from detached_display_media_cleanup')
check('member cannot inspect detached media queue',isErr(r),r)
await db.exec(`update detached_display_media_cleanup set queued_at=now()-interval '1 hour' where path='${avatar}';
update profiles set avatar_path='${avatar}' where id='${A}';`)
r=await one(`select media_cleanup_unreferenced('avatars','${avatar}') eligible`)
check('active avatar cannot be claimed',r.eligible===false,r)
await db.exec(`update profiles set avatar_path='${fresh}' where id='${A}';
update detached_display_media_cleanup set queued_at=now()-interval '1 hour' where path='${avatar}';`)
await db.exec('set role service_role')
const avatars=(await db.query('select * from media_cleanup_claim(25)')).rows
const av=avatars.find(x=>x.bucket==='avatars'&&x.path===avatar)
check('detached avatar can be claimed after grace period',!!av,avatars)
await db.exec('reset role')
r=await as(A,`update profiles set avatar_path='${avatar}' where id='${A}'`)
check('claimed avatar cannot be reattached',isErr(r),r)
if(av){
  await db.exec(`delete from storage.objects where bucket_id='avatars' and name='${avatar}';set role service_role;`)
  r=await one(`select media_cleanup_finish('avatars','${avatar}','${av.token}') done`)
  check('removed avatar is confirmed after object absence',r.done===true,r)
  await db.exec('reset role')
}else check('removed avatar is confirmed after object absence',false,'claim absent')
r=await one(`select count(*)::int n from detached_display_media_cleanup where bucket='avatars' and path='${avatar}' and confirmed_at is not null`)
check('avatar queue records confirmation',r.n===1,r)
const org=(await one(`insert into associations(name,owner_id) values('Cleanup Society','${A}') returning id`)).id
const ev=(await one(`insert into events(association_id,title,category,starts_at) values('${org}','Cleanup Event','social',now()+interval '1 day') returning id`)).id
const cover='events/'+ev+'/cover.jpg',gallery='events/'+ev+'/gallery.jpg',logo='associations/'+org+'/logo.jpg'
await db.exec(`update events set cover_path='${cover}' where id='${ev}';
insert into event_gallery(event_id,path) values('${ev}','${gallery}');
update associations set logo_path='${logo}' where id='${org}';
update events set cover_path=null where id='${ev}';
delete from event_gallery where event_id='${ev}';
update associations set logo_path=null where id='${org}';`)
r=await one(`select count(*)::int n from detached_display_media_cleanup where bucket='community-media' and path in ('${cover}','${gallery}','${logo}') and confirmed_at is null`)
check('detached event cover, gallery and organisation logo are queued',r.n===3,r)
await db.exec(`update events set cover_path='${cover}' where id='${ev}'`)
r=await one(`select media_cleanup_unreferenced('community-media','${cover}') eligible,media_cleanup_unreferenced('community-media','${gallery}') detached`)
check('shared-bucket cleanup protects current event cover and recognizes detached gallery',r.eligible===false&&r.detached===true,r)

const unused=A+'/unused-janazah.jpg',used=A+'/referenced-janazah.jpg',next=A+'/next-janazah.jpg'
await db.exec(`insert into storage.objects(bucket_id,name) values('janazah-photos','${unused}'),('janazah-photos','${used}'),('janazah-photos','${next}')`)
let q=await as(A,`insert into janazah_announcements(deceased_name,district,date_of_death,family_consent,photo_path,photo_consent) values('Cleanup Fixture','Colombo',current_date-1,true,'${used}',true) returning id`)
const notice=q[0].id
r=await as(A,`select queue_my_abandoned_upload('janazah-photos','${used}') queued`)
check('referenced Janazah photo cannot enter abandoned queue',r[0]?.queued===false,r)
r=await as(A,`delete from storage.objects where bucket_id='janazah-photos' and name='${used}' returning name`)
check('direct uploader deletion cannot erase referenced photo',Array.isArray(r)&&r.length===0,r)
r=await as(A,`update janazah_announcements set photo_path='${next}',photo_consent=true where id='${notice}' returning id`)
check('pending notice photo can be replaced',Array.isArray(r)&&r.length===1,r)
r=await as(A,`select queue_my_abandoned_upload('janazah-photos','${used}') queued`)
check('historical revision preserves replaced photo',r[0]?.queued===false,r)
r=await as(null,`select queue_my_abandoned_upload('janazah-photos','${unused}')`)
check('guest cannot queue an abandoned upload',isErr(r),r)
r=await as(A,"select queue_my_abandoned_upload('janazah-photos','11111111-1111-1111-1111-111111111111/other.jpg')")
check('cannot queue another namespace',isErr(r),r)
r=await as(A,`select queue_my_abandoned_upload('janazah-photos','${unused}') queued`)
check('own unused Janazah upload can be queued',r[0]?.queued===true,r)
await db.exec(`update detached_display_media_cleanup set queued_at=now()-interval '1 hour' where bucket='janazah-photos' and path='${unused}';set role service_role;`)
const claims=(await db.query('select * from media_cleanup_claim(25)')).rows
const jc=claims.find(x=>x.bucket==='janazah-photos'&&x.path===unused)
check('worker claims explicitly abandoned Janazah file after grace',!!jc,claims)
await db.exec('reset role')
r=await as(A,`update janazah_announcements set photo_path='${unused}',photo_consent=true where id='${notice}' returning id`)
check('retired Janazah file cannot be attached to notice',isErr(r),r)
if(jc){
  await db.exec(`delete from storage.objects where bucket_id='janazah-photos' and name='${unused}';set role service_role;`)
  r=await one(`select media_cleanup_finish('janazah-photos','${unused}','${jc.token}') done`)
  check('worker verifies abandoned Janazah removal',r.done===true,r)
  await db.exec('reset role')
}else check('worker verifies abandoned Janazah removal',false,'claim absent')

const other='00000000-0000-0000-0000-000000009902'
await db.exec(`insert into auth.users(id,email) values('${other}','other-cleanup@example.test')`)
const detached=A+'/owned-detached.jpg',current=A+'/owned-current.jpg',foreign=other+'/owned-detached.jpg',unsupported=A+'/private.pdf'
await db.exec(`insert into storage.objects(bucket_id,name,owner_id) values
 ('avatars','${detached}','${A}'),('avatars','${current}','${A}'),('avatars','${foreign}','${other}'),('member-documents','${unsupported}','${A}');
 update profiles set avatar_path='${current}' where id='${A}';`)
r=await as(A,'select my_account_storage_readiness() d')
check('own readiness counts detached and retained files, excludes other owners',r[0]?.d?.owned===3&&r[0]?.d?.eligible===1&&r[0]?.d?.review===2,r)
r=await as(null,'select my_account_storage_readiness()')
check('guest cannot access account storage readiness',isErr(r),r)
r=await as(A,`select queue_my_account_detached_uploads('${other}','QUEUE DETACHED FILES')`)
check('cannot queue on behalf of another account',isErr(r),r)
r=await as(A,`select queue_my_account_detached_uploads('${A}',null)`)
check('explicit confirmation required for detached queue',isErr(r),r)
r=await as(A,`select queue_my_account_detached_uploads('${A}','QUEUE DETACHED FILES') n`)
check('queues only owned detached supported file',r[0]?.n===1,r)
r=await one(`select count(*)::int n from detached_display_media_cleanup where path in ('${current}','${foreign}','${unsupported}')`)
check('referenced, foreign and unsupported files not queued',r.n===0,r)
r=await as(A,`select queue_my_account_detached_uploads('${A}','QUEUE DETACHED FILES') n`)
check('repeat queue request is idempotent',r[0]?.n===0,r)
r=await one(`select count(*)::int n from storage.objects where name in ('${detached}','${current}','${foreign}','${unsupported}')`)
check('queue never removes Storage metadata',r.n===4,r)
r=await as(A,'select my_account_storage_readiness() d')
check('queued file remains counted until actual cleanup',r[0]?.d?.queued===1&&r[0]?.d?.owned===3,r)
r=await as(A,'select my_account_storage_readiness() d')
check('readiness identifies the caller-owned active avatar',r[0]?.d?.active_avatar===true,r)
r=await as(A,`delete from storage.objects where bucket_id='avatars' and name='${current}' returning name`)
check('member cannot directly delete an active avatar',Array.isArray(r)&&r.length===0,r)
r=await as(A,`select detach_my_account_avatar('${other}','REMOVE PROFILE PHOTO')`)
check('cannot detach another account avatar',isErr(r),r)
r=await as(A,`select detach_my_account_avatar('${A}',null)`)
check('avatar detachment requires explicit confirmation',isErr(r),r)
r=await as(A,`select detach_my_account_avatar('${A}','REMOVE PROFILE PHOTO') d`)
check('member can explicitly detach own active avatar',r[0]?.d===true,r)
r=await one(`select avatar_path from profiles where id='${A}'`)
check('avatar is detached from profile',r.avatar_path===null,r)
r=await one(`select count(*)::int n from detached_display_media_cleanup where bucket='avatars' and path='${current}' and confirmed_at is null`)
check('detached avatar is durably queued',r.n===1,r)
r=await one(`select count(*)::int n from storage.objects where bucket_id='avatars' and name='${current}'`)
check('avatar preparation does not remove bytes or metadata',r.n===1,r)
r=await as(A,`select detach_my_account_avatar('${A}','REMOVE PROFILE PHOTO') d`)
check('avatar detachment is idempotent',r[0]?.d===false,r)
r=await as(A,'select my_account_storage_readiness() d')
check('queued avatar no longer appears active and still counts as owned',r[0]?.d?.active_avatar===false&&r[0]?.d?.queued===2&&r[0]?.d?.owned===3,r)
await db.exec(`update detached_display_media_cleanup set queued_at=now()-interval '1 hour' where bucket='avatars' and path in ('${detached}','${current}');`)
const janScoped=A+'/scoped-janazah.jpg'
await db.exec(`insert into detached_display_media_cleanup(bucket,path,queued_at) values('janazah-photos','${janScoped}',now()-interval '1 hour');`)
r=await as(A,"select media_cleanup_claim_bucket('avatars',25)")
check('member cannot claim scoped cleanup',isErr(r),r)
r=await as(null,"select media_cleanup_preview_bucket('avatars')")
check('guest cannot preview scoped cleanup',isErr(r),r)
await db.exec('set role service_role')
r=await one("select media_cleanup_preview_bucket('avatars') n")
check('scoped avatar preview includes own eligible fixture paths',r.n>=2,r)
r=await one("select media_cleanup_preview_bucket('janazah-photos') n")
check('scoped Janazah preview excludes avatar fixtures',r.n>=1,r)
const scoped=(await db.query("select * from media_cleanup_claim_bucket('avatars',50)")).rows
check('scoped claim returns only avatars, including both detached fixtures',scoped.every(x=>x.bucket==='avatars')&&scoped.some(x=>x.path===detached)&&scoped.some(x=>x.path===current),scoped)
await db.exec('reset role')
r=await one(`select count(*)::int n from media_cleanup_leases where bucket='janazah-photos' and path='${janScoped}'`)
check('avatar claim leaves Janazah fixture untouched',r.n===0,r)
r=await one(`select count(*)::int n from storage.objects where bucket='avatars' and name='${current}'`.replace("where bucket=","where bucket_id="))
check('scoped claim does not remove storage metadata',r.n===1,r)
let invalid=false
await db.exec('set role service_role')
try{await db.query("select media_cleanup_claim_bucket(null,25)")}catch{invalid=true}
await db.exec('reset role')
check('null scope rejected by claim',invalid)
finish()
