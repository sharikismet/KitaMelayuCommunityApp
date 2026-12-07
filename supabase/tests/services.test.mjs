// Phase 8 focused authorisation, validation, approval and privacy checks.
import { setup } from './harness.mjs'
const {db,as,check,finish,isErr}=await setup('services')
const U='00000000-0000-0000-0000-000000008001',O='00000000-0000-0000-0000-000000008002'
const R='00000000-0000-0000-0000-000000008003',M='00000000-0000-0000-0000-000000008004',A='00000000-0000-0000-0000-000000008005'
const N='00000000-0000-0000-0000-000000008006'
await db.exec(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('${U}','owner@example.com',now(),'{"full_name":"Business Owner"}'),
('${O}','other@example.com',now(),'{"full_name":"Other Member"}'),
('${R}','rep@example.com',now(),'{"full_name":"Verified Rep"}'),
('${M}','mod@example.com',now(),'{"full_name":"Moderator"}'),
('${A}','admin@example.com',now(),'{"full_name":"Administrator"}'),
('${N}','new@example.com',now(),'{"full_name":"Unapproved Employer"}');
insert into user_roles(user_id,role) values('${R}','verified_rep'),('${M}','moderator'),('${A}','admin');
insert into associations(id,name,description,district,owner_id,status,verified) values
('10000000-0000-0000-0000-000000008001','Community Sports Club','Approved organiser','Colombo','${U}','approved',true);
update association_members set role='organizer',status='active' where association_id='10000000-0000-0000-0000-000000008001' and user_id='${U}';`)
const j=x=>`'${JSON.stringify(x).replaceAll("'","''")}'::jsonb`
const val=async(u,sql)=>{const r=await as(u,`select ${sql} v`);return isErr(r)?r:r[0]?.v}
let r,id

r=await as(null,`select services_save_entry('businesses',null,'{}')`);check('guest cannot submit service content',isErr(r),r)
r=await as(U,`insert into service_entries(module,kind,title,summary,owner_id) values('businesses','business','Bypass','Long enough summary','${U}')`);check('direct table writes denied',isErr(r),r)
id=await val(U,`services_save_entry('businesses',null,${j({kind:'business',title:'Kita Foods',summary:'Community catering and traditional food service.',category:'Food & catering',district:'Colombo',contact_phone:'0112345678'})})`)
check('member submits owner-managed business',typeof id==='string'&&!isErr(id),id)
r=await as(O,`select services_list('businesses')`);check('pending business is not public',r.length===0,r)
r=await as(R,`select services_mod_review('${id}','approve','Contact and ownership reviewed')`);check('authorised staff approves ordinary directory content',!isErr(r),r)
r=await val(O,`services_entry('${id}')`);check('approved business is public and genuinely verified',r.title==='Kita Foods'&&r.verified===true,r)
await as(O,`select services_toggle_save('${id}',true)`)
r=await as(O,`select services_saved('businesses') v`);check('members save approved businesses',r.length===1,r)
r=await val(O,`services_claim('${id}','I am the registered manager of this business')`);check('member submits documented ownership claim',typeof r==='string',r)
r=await as(M,`select services_mod_issues() v`);check('moderator cannot see admin-only ownership claims',r.length===0,r)
r=await as(A,`select services_mod_issues() v`);check('administrator sees pending ownership claim',r.some(x=>x.v.issue==='claim'),r)
const claim=(await db.query(`select id from service_claims where entry_id='${id}'`)).rows[0].id
await as(A,`select services_mod_claim('${claim}',true,'Relationship verified externally')`)
r=await db.query(`select owner_id from service_entries where id='${id}'`);check('approved claim transfers listing management',r.rows[0].owner_id===O,r.rows)

r=await as(N,`select services_save_entry('jobs',null,${j({kind:'job',title:'Private Job',summary:'A legitimate role with external applications.',external_url:'https://example.com/apply',expires_at:'2099-01-01T00:00:00Z'})})`)
check('unapproved employer cannot publish opportunities',isErr(r),r)
const job=await val(O,`services_save_entry('jobs',null,${j({kind:'job',title:'Catering Assistant',summary:'A legitimate role with external applications only.',external_url:'https://example.com/apply',expires_at:'2099-01-01T00:00:00Z'})})`)
check('approved business owner submits job without applicant documents',typeof job==='string',job)
r=await db.query(`select data ? 'cv' has_cv from service_entries where id='${job}'`);check('job record collects no private applicant document',r.rows[0].has_cv===false,r.rows)

r=await as(U,`select services_save_entry('heritage',null,${j({kind:'article',title:'Unlabelled story',summary:'A community historical account needing classification.'})})`)
check('heritage requires evidence or recollection classification',isErr(r),r)
const heritage=await val(U,`services_save_entry('heritage',null,${j({kind:'oral_history',title:'A recollection of Slave Island',summary:'An attributed community recollection for moderator review.',evidence_kind:'personal_recollection',source_label:'Recorded recollection by contributor'})})`)
check('heritage preserves explicit recollection classification',typeof heritage==='string',heritage)
r=await db.query(`select count(*)::int n from persons`);check('heritage submission never imports private genealogy',r.rows[0].n===0,r.rows)

r=await as(U,`select services_save_entry('language',null,${j({kind:'word',title:'Unverified word',summary:'A possible term without native speaker attribution.'})})`)
check('language contribution requires Sri Lankan Malay attribution',isErr(r),r)
const language=await val(U,`services_save_entry('language',null,${j({kind:'word',title:'Reviewed term',summary:'A Sri Lankan Malay term submitted for community review.',translation:'Example meaning',pronunciation:'Contributor guidance',source_label:'Native speaker contributor'})})`)
check('attributed language material can enter review',typeof language==='string',language)

r=await as(U,`select services_save_entry('recipes',null,${j({kind:'recipe',title:'Incomplete recipe',summary:'A recipe without usable preparation details.',ingredients:[],instructions:[]})})`)
check('recipe requires ingredients and instructions',isErr(r),r)
const recipe=await val(U,`services_save_entry('recipes',null,${j({kind:'recipe',title:'Family recipe',summary:'A complete family recipe submitted for community review.',ingredients:['1 cup rice'],instructions:['Wash and prepare carefully']})})`)
check('complete recipe enters moderation',typeof recipe==='string',recipe)

r=await as(O,`select services_save_entry('sports',null,${j({kind:'fixture',title:'Unauthorised fixture',summary:'A fixture submitted without an authorised organiser.'})})`)
check('ordinary member cannot manage sports fixtures',isErr(r),r)
const sport=await val(U,`services_save_entry('sports',null,${j({kind:'tournament',title:'Community Tournament',summary:'An authorised organisation tournament and registration.',organisation_id:'10000000-0000-0000-0000-000000008001'})})`)
check('authorised organisation organiser manages sports',typeof sport==='string',sport)

r=await as(U,`select services_save_entry('mosques',null,${j({kind:'mosque',title:'Community Mosque',summary:'A submitted mosque listing with an unsourced schedule.',contact_phone:'0110000000',prayer_schedule:{fajr:'05:00'}})})`)
check('mosque prayer schedules require an identified source',isErr(r),r)
const mosque=await val(U,`services_save_entry('mosques',null,${j({kind:'mosque',title:'Community Mosque',summary:'A mosque listing without fabricated prayer information.',contact_phone:'0110000000',district:'Colombo'})})`)
check('mosque can be submitted without fabricated prayer times',typeof mosque==='string',mosque)

const appeal=await val(U,`services_save_entry('assistance',null,${j({kind:'fundraising',title:'Education assistance',summary:'A privacy-preserving educational support appeal.',external_instructions:'Contact the verified organiser through the listed programme.',external_url:'https://example.com/programme'})})`)
check('assistance appeal enters mandatory review',typeof appeal==='string',appeal)
r=await as(R,`select services_mod_review('${appeal}','approve','Organiser information checked')`);check('verified representative cannot approve fundraising',isErr(r),r)
r=await as(M,`select services_mod_review('${appeal}','approve','Organiser and privacy safeguards checked')`);check('moderator genuinely approves fundraising',!isErr(r),r)

await as(O,`select services_report('${id}','The contact details need correction')`)
r=await as(M,`select services_mod_issues() v`);check('moderator sees safety report without private content',r.some(x=>x.v.issue==='report'&&!JSON.stringify(x.v).includes('owner@example.com')),r)
r=await as(O,`select * from service_reports`);check('reports are not directly browsable',isErr(r),r)
const report=(await db.query(`select id from service_reports limit 1`)).rows[0].id
await as(M,`select services_mod_report('${report}','dismissed','Contact information independently confirmed')`)
check('report resolution is audited',(await db.query(`select count(*)::int n from audit_logs where action='service.report_dismissed'`)).rows[0].n===1,null)

await as(R,`select services_mod_review('${heritage}','approve','Attribution and recollection label reviewed')`)
r=await as(O,`select sahabat_search('Slave Island') v`);check('Sahabat retrieves approved content with source links',Array.isArray(r)&&r.some(x=>x.v.id===heritage&&x.v.route===`/heritage/${heritage}`),r)
r=await as(O,`select sahabat_search('private genealogy') v`);check('Sahabat never searches private genealogy or messages',r.length===0,r)
r=await as(O,`select sahabat_search('forgot my password') v`);check('Sahabat retrieves approved Help FAQs deterministically',Array.isArray(r)&&r.some(x=>x.v.type==='faq'&&x.v.route==='/settings/security'),r)

await as(A,`select admin_set_module('recipes','maintenance',true,'Scheduled maintenance','UPDATE')`)
r=await as(U,`select services_save_entry('recipes',null,${j({kind:'recipe',title:'Blocked recipe',summary:'This write must be blocked during maintenance.',ingredients:['Rice'],instructions:['Cook']})})`)
check('maintenance blocks backend service writes',isErr(r),r)
r=await as(O,`select services_report('${id}','A safety report remains available in maintenance')`);check('safety reporting remains available during maintenance',!isErr(r),r)
await as(A,`select admin_set_module('recipes','enabled',true,'Maintenance completed','UPDATE')`)

r=await db.query(`select count(*)::int n from platform_modules where implemented and status='enabled' and key in ('businesses','jobs','heritage','language','recipes','sports','mosques','assistance','sahabat')`)
check('all completed service modules are enabled in central registry',r.rows[0].n===9,r.rows)
const org='10000000-0000-0000-0000-000000008001'
r=await as(O,`select services_save_entry('businesses',null,${j({kind:'business',title:'False affiliation',summary:'Unauthorised affiliation fixture',contact_phone:'0110000000',organisation_id:org})})`)
check('unrelated member cannot attach an organisation to a listing',isErr(r),r)
r=await as(O,`select services_save_entry('jobs',null,${j({kind:'job',title:'Unsafe link',summary:'Unsafe application link fixture',external_url:'javascript:alert(1)',expires_at:'2099-01-01T00:00:00Z'})})`)
check('non HTTP(S) application link rejected',isErr(r),r)
r=await as(O,`select services_save_entry('jobs',null,${j({kind:'job',title:'No expiry',summary:'Missing job expiry fixture',external_url:'https://example.com/apply'})})`)
check('job submission requires expiry',isErr(r),r)
const own=await val(A,`services_save_entry('businesses',null,${j({title:'Admin business',summary:'Independent review test fixture',contact_phone:'0110000000'})})`)
r=await as(A,`select services_mod_review('${own}','approve','Self review attempt')`)
check('administrator cannot approve own listing',isErr(r),r)
r=await as(M,`select services_mod_review('${own}','approve','Independent review')`)
check('independent moderator can approve listing',!isErr(r),r)
const ownClaim=await val(A,`services_claim('${id}','Test ownership claim')`)
r=await as(A,`select services_mod_claim('${ownClaim}',true,'Self claim attempt')`)
check('administrator cannot approve own claim',isErr(r),r)
await db.exec(`update service_entries set status='approved',expires_at=now()-interval '1 day' where id='${job}'`)
r=await as(U,`select services_entry('${job}')`)
check('ordinary visitor cannot open expired opportunity',isErr(r),r)
r=await as(O,`select services_entry('${job}')`)
check('owner can still manage expired opportunity',!isErr(r),r)
await as(A,`select admin_set_module('recipes','maintenance',true,'QA maintenance','UPDATE')`)
r=await as(U,`select services_attach_media('${recipe}','${U}/recipes/test.jpg','image',null)`)
check('service attachment registration respects maintenance',isErr(r),r)
await as(A,`select admin_set_module('recipes','enabled',true,'QA completed','UPDATE')`)
const mosquePin=await val(O,`services_save_entry('mosques',null,${j({kind:'mosque',title:'Map fixture mosque',summary:'Fictional public location for staging QA',district:'Colombo',latitude:'6.9271',longitude:'79.8612'})})`)
r=await as(null,"select mosque_map_pins('Colombo') v")
check('pending mosque coordinate is not exposed to guests',Array.isArray(r)&&!r.some(x=>x.v.id===mosquePin),r)
r=await as(M,`select services_mod_review('${mosquePin}','approve','Independent location review')`)
check('independent reviewer approves mosque location',!isErr(r),r)
r=await as(null,"select mosque_map_pins('Colombo') v")
check('approved community mosque coordinates are visible with public metadata only',Array.isArray(r)&&r.some(x=>x.v.id===mosquePin&&Number(x.v.latitude)===6.9271&&!('owner_id' in x.v)),r)
r=await as(null,"select mosque_map_pins('Gampaha') v")
check('district filters exclude other community locations',Array.isArray(r)&&!r.some(x=>x.v.id===mosquePin),r)
r=await as(O,`select services_save_entry('mosques',null,${j({kind:'mosque',title:'Invalid coordinate',summary:'Fictional invalid coordinate for QA',latitude:'999',longitude:'80'})})`)
check('invalid mosque coordinates rejected',isErr(r),r)
finish()
