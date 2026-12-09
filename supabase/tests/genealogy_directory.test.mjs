import { setup } from './harness.mjs'
const { db, as, check, finish, isErr }=await setup('genealogy-directory')
const A='00000000-0000-0000-0000-000000004501',B='00000000-0000-0000-0000-000000004502',C='00000000-0000-0000-0000-000000004503',O='00000000-0000-0000-0000-000000004504'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('${A}','owner@fixture.example',now(),'{"full_name":"Tree Owner"}'),
('${B}','member@fixture.example',now(),'{"full_name":"Amina Noor Salleh"}'),
('${C}','hidden@fixture.example',now(),'{"full_name":"Amina Noor Salleh"}'),
('${O}','outsider@fixture.example',now(),'{"full_name":"Outside Member"}');
update public.profiles set is_public=true,connection_discoverable=true where id='${B}';
update public.profiles set connection_discoverable=false where id='${C}';`)
const j=o=>"'"+JSON.stringify(o).replace(/'/g,"''")+"'::jsonb"
const val=async(u,sql)=>{const r=await as(u,'select '+sql+' v');return isErr(r)?r:r[0].v}
const list=async(u,fn)=>{const r=await as(u,"select coalesce(jsonb_agg(x),'[]'::jsonb) v from "+fn+' x');return isErr(r)?r:r[0].v}
const tree=await val(A,`genealogy_create_tree(${j({name:'Salleh historical branch'})})`)
check('creates fixture tree',typeof tree==='string',tree)
const add=async d=>(await val(A,`genealogy_save_person('${tree}',null,${j(d)},null)`)).id
const historical=await add({given_name:'Historical',middle_names:'Noor',surname:'Married',birth_surname:'Salleh',living_status:'deceased',birth_year:1920,death_year:1990,discoverable:true})
const second=await add({given_name:'Ancestor',surname:'Salleh',living_status:'deceased',birth_year:1890,death_year:1955,discoverable:true})
const hidden=await add({given_name:'Unshared',surname:'Salleh',living_status:'deceased',birth_year:1910,death_year:1990})
const restricted=await add({given_name:'Restricted',surname:'Salleh',living_status:'deceased',birth_year:1910,death_year:1990,discoverable:true,restricted:true})
const child=await add({given_name:'Historical child',surname:'Salleh',living_status:'deceased',birth_year:1920,death_year:1930,discoverable:true})
const living=await add({given_name:'Amina',middle_names:'Noor',surname:'Married',birth_surname:'Salleh',living_status:'living'})
check('all fixture records saved',[historical,second,hidden,restricted,child,living].every(x=>typeof x==='string'))
await val(A,`genealogy_add_relative('${historical}','parent',null,'${second}','biological','family_confirmed',null,null,'{}')`)
await val(A,`genealogy_add_relative('${living}','parent',null,'${historical}','biological','family_confirmed',null,null,'{}')`)
await val(A,'genealogy_set_discovery(true)')
let r=await list(O,"genealogy_directory_search('Salleh')")
check('existing trees are not silently published',Array.isArray(r)&&r.length===0,r)
r=await val(O,`genealogy_set_directory('${tree}',true)`);check('outsider cannot publish a tree',isErr(r),r)
await val(A,`genealogy_set_directory('${tree}',true)`)
r=await list(O,"genealogy_directory_search('Salleh')")
check('surname and maiden surname return only shared deceased adults',Array.isArray(r)&&r.length===2&&r.some(x=>x.id===historical)&&r.some(x=>x.id===second),r)
r=await val(O,`genealogy_directory_preview('${tree}')`)
check('historical preview has only permitted people and edges',r?.persons?.length===2&&r.relationships?.length===1&&r.persons.every(x=>!('linked_user_id'in x)&&!('notes'in x)),r)
r=await val(O,`genealogy_tree('${tree}')`);check('directory does not grant private tree access',isErr(r),r)
r=await list(null,"genealogy_directory_search('Salleh')");check('guests cannot browse the member directory',isErr(r),r)
r=await val(null,`genealogy_directory_preview('${tree}')`);check('guests cannot open historical previews',isErr(r),r)
r=await list(O,`genealogy_member_candidates('${living}')`);check('outsider cannot search accounts for someone else’s record',isErr(r),r)
r=await list(A,`genealogy_member_candidates('${living}')`)
check('full first middle and birth surname match only discoverable verified account',Array.isArray(r)&&r.length===1&&r[0].id===B&&!('email'in r[0]),r)
r=await list(A,`genealogy_member_candidates('${historical}')`);check('deceased people have no account candidates',Array.isArray(r)&&r.length===0,r)
r=await val(A,`genealogy_invite_claim_member('${living}','${C}')`);check('hidden member cannot be invited through name match',isErr(r),r)
r=await val(A,`genealogy_invite_claim_member('${living}','${B}')`);check('owner can request confirmation',!isErr(r),r)
let claim=(await db.query(`select status,user_id from genealogy_claims where person_id='${living}'`)).rows[0]
check('name match creates pending consent, not an automatic account link',claim?.status==='pending_member'&&claim.user_id===B,claim)
r=(await db.query(`select linked_user_id from persons where id='${living}'`)).rows[0]
check('person remains unlinked until confirmation',r?.linked_user_id===null,r)
await val(A,'genealogy_set_discovery(false)')
r=await list(O,"genealogy_directory_search('Salleh')");check('global discovery off immediately hides directory records',Array.isArray(r)&&r.length===0,r)
r=await val(O,`genealogy_directory_preview('${tree}')`);check('disabled discovery also denies a direct preview URL',isErr(r),r)
await val(A,'genealogy_set_discovery(true)')
await val(A,`genealogy_set_directory('${tree}',false)`)
r=await val(O,`genealogy_directory_preview('${tree}')`);check('directory revocation immediately hides preview',isErr(r),r)
finish()
