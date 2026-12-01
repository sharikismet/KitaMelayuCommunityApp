// Phase 6 upgrade test: social rows created under 0008 survive and become RPC-authorised.
import { setup } from './harness.mjs'
const {db,as,check,finish,isErr,applyRest}=await setup('community-migration',{until:'0008'})
const A='00000000-0000-0000-0000-000000001101',B='00000000-0000-0000-0000-000000001102'
const P='00000000-0000-0000-0000-0000000011a1',C='00000000-0000-0000-0000-0000000011b1',M='00000000-0000-0000-0000-0000000011c1'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('${A}','old-a@test',now(),'{"full_name":"Earlier Aisha"}'),('${B}','old-b@test',now(),'{"full_name":"Earlier Bilal"}');
insert into posts(id,author_id,body,image_path) values('${P}','${A}','An earlier community post','${A}/old.jpg');
insert into conversations(id,kind) values('${C}','community');
insert into conversation_members(conversation_id,user_id,last_read_at) values('${C}','${A}',now()),('${C}','${B}',null);
insert into messages(id,conversation_id,sender_id,body) values('${M}','${C}','${A}','An earlier community message');`)
await applyRest()
let r
r=await db.query(`select count(*)::int n from posts where id='${P}'`);check('existing post preserved',r.rows[0].n===1,r.rows)
r=await db.query(`select count(*)::int n from messages where id='${M}'`);check('existing message preserved',r.rows[0].n===1,r.rows)
r=await db.query(`select audience,deleted_at from posts where id='${P}'`);check('existing post receives safe member audience',r.rows[0].audience==='members'&&r.rows[0].deleted_at===null,r.rows)
r=await db.query(`select kind,request_status from conversations where id='${C}'`);check('legacy community conversation becomes accepted community direct-compatible thread',r.rows[0].kind==='community'&&r.rows[0].request_status==='accepted',r.rows)
r=await as(B,`select community_feed()`);check('existing post appears through authorised feed RPC',r.length===1&&r[0].community_feed.id===P,r)
r=await as(B,`select community_messages('${C}')`);check('existing participant reads message through community RPC',r.length===1&&r[0].community_messages.body==='An earlier community message',r)
r=await as(B,`select * from messages`);check('direct message table access removed after upgrade',isErr(r),r)
r=await as(null,`select community_feed()`);check('upgrade does not expose existing posts to guests',isErr(r),r)
r=await db.query(`select count(*)::int n from storage.buckets where id='community-media' and public=false`);check('private community media bucket created',r.rows[0].n===1,r.rows)
finish()
