import {setup} from './harness.mjs'
const {db,as,check,finish,isErr}=await setup('push-delivery')
const A='00000000-0000-0000-0000-000000009701',B='00000000-0000-0000-0000-000000009702',SA='00000000-0000-0000-0000-000000009711',SB='00000000-0000-0000-0000-000000009712',IA='00000000-0000-0000-0000-000000009721',IB='00000000-0000-0000-0000-000000009722'
const TA='fictional-device-A-123456789',TB='fictional-device-B-123456789'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values('${A}','a@example.test',now(),'{"full_name":"A"}'),('${B}','b@example.test',now(),'{"full_name":"B"}'); insert into auth.sessions values('${SA}','${A}'),('${SB}','${B}'); insert into public.push_device_registrations(installation_id,user_id,session_id,token) values('${IA}','${A}','${SA}','${TA}'),('${IB}','${B}','${SB}','${TB}');`)
const query=async(sql,params=[]) => (await db.query(sql,params)).rows
const notify=async(u)=>(await query("insert into public.notifications(user_id,kind,title,body) values($1,'test','Private test','Private fictional body') returning id",[u]))[0].id
const n=await notify(A)
let rows=await query('select installation_id from public.push_delivery_queue')
check('only inbox recipient device queued',rows.length===1&&rows[0].installation_id===IA,rows)
check('guest cannot claim',isErr(await as(null,'select * from public.push_delivery_claim()')))
check('member cannot claim',isErr(await as(A,'select * from public.push_delivery_claim()')))
check('member cannot view queue',isErr(await as(A,'select * from public.push_delivery_queue')))
let c=(await query('select * from public.push_delivery_claim()'))[0]
check('one job claimed',!!c,c)
check('live lease excludes double claim',(await query('select * from public.push_delivery_claim()')).length===0)
let target=await query('select public.push_delivery_target($1,$2) token',[c.id,c.lease])
check('only correct live token returned',target[0].token===TA)
let env=(await query('select public.push_delivery_envelope($1,$2) envelope',[c.id,c.lease]))[0].envelope
check('delivery envelope contains only token and kind',env?.token===TA&&env?.kind==='test'&&Object.keys(env).length===2)
check('member cannot resolve envelope',isErr(await as(A,"select public.push_delivery_envelope('"+c.id+"','"+c.lease+"')")))
check('wrong lease cannot resolve envelope',(await query('select public.push_delivery_envelope($1,$2) envelope',[c.id,IB]))[0].envelope===null)
target=await query('select public.push_delivery_target($1,$2) token',[c.id,IB])
check('wrong lease returns null',target[0].token===null)
await query('update public.notifications set read_at=now() where id=$1',[n])
target=await query('select public.push_delivery_target($1,$2) token',[c.id,c.lease])
check('read notification not sent',target[0].token===null)
await query("select public.push_delivery_finish($1,$2,'skip',null)",[c.id,c.lease])
await notify(B)
c=(await query('select * from public.push_delivery_claim()'))[0]
await query('delete from auth.sessions where id=$1',[SB])
target=await query('select public.push_delivery_target($1,$2) token',[c.id,c.lease])
check('logout cascades queue and blocks send',target[0].token===null)
await notify(A)
c=(await query('select * from public.push_delivery_claim()'))[0]
await query("select public.push_delivery_finish($1,$2,'retry',null)",[c.id,c.lease])
check('retry delayed',(await query('select * from public.push_delivery_claim()')).length===0)
await query('update public.push_delivery_queue set available_at=now() where id=$1',[c.id])
c=(await query('select * from public.push_delivery_claim()'))[0]
await query("update public.push_device_registrations set token='rotated-fictional-token-123456' where installation_id=$1",[IA])
await query("select public.push_delivery_finish($1,$2,'invalid',$3)",[c.id,c.lease,TA])
check('stale invalid-token response preserves rotated token',(await query('select count(*)::int n from public.push_device_registrations where installation_id=$1',[IA]))[0].n===1)
await query("delete from public.push_delivery_queue")
await notify(A)
await notify(A)
const batch=await query('select * from public.push_delivery_claim()')
check('two jobs for same device claimed',batch.length===2)
const staleToken=(await query('select token from public.push_device_registrations where installation_id=$1',[IA]))[0].token
let done=await query("select public.push_delivery_finish($1,$2,'invalid',$3) ok",[batch[0].id,batch[0].lease,staleToken])
check('invalid token completion succeeds',done[0].ok===true)
check('invalid token cascades remaining claimed jobs',(await query('select public.push_delivery_envelope($1,$2) envelope',[batch[1].id,batch[1].lease]))[0].envelope===null)
done=await query("select public.push_delivery_finish($1,$2,'skip',null) ok",[batch[1].id,batch[1].lease])
check('cascade skip is successful, not unconfirmed',done[0].ok===true)
done=await query("select public.push_delivery_finish($1,$2,'sent',null) ok",[batch[1].id,batch[1].lease])
check('missing sent job remains unconfirmed',done[0].ok===false)
finish()
