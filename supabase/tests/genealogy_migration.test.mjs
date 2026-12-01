// Phase 5 upgrade suite: seeds genealogy rows the Phase 1 schema allowed (public trees, owner-set
// account links, cross-tree and duplicate relationships, pre-approved link requests) under 0007,
// applies 0008, and proves records are preserved while unsafe states are neutralised.
// Usage: pnpm test:db
import { setup } from './harness.mjs'
const { db, as, check, finish, isErr, applyRest } = await setup('genealogy-migration', { until: '0007' })

const A = '00000000-0000-0000-0000-000000000951', B = '00000000-0000-0000-0000-000000000952', O = '00000000-0000-0000-0000-000000000953'
const T1 = '00000000-0000-0000-0000-0000000009a1', T2 = '00000000-0000-0000-0000-0000000009a2'
const P = (n) => `00000000-0000-0000-0000-0000000009b${n}`
await db.exec(`
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ('${A}','a@example.com',now(),'{"full_name":"Aisha Owner"}'), ('${B}','b@example.com',now(),'{"full_name":"Bashir Member"}'), ('${O}','o@example.com',now(),'{"full_name":"Outsider"}');
  insert into family_trees (id, owner_id, name, is_private) values ('${T1}','${A}','Public tree (Phase 1)', false), ('${T2}','${B}','Other tree', true);
  insert into tree_collaborators (tree_id, user_id, can_edit) values ('${T1}','${B}', true);
  insert into persons (id, tree_id, given_name, surname, birth_year, is_living, linked_user_id) values
    ('${P(1)}','${T1}','Aisha','Owner',1985,true,'${A}'),
    ('${P(2)}','${T1}','Bashir','Member',1988,true,'${B}'),
    ('${P(3)}','${T1}','Old','Grandfather',1900,false,null),
    ('${P(4)}','${T2}','Other','Person',1950,false,null);
  insert into relationships (tree_id, person_a, person_b, kind, confirmed) values
    ('${T1}','${P(3)}','${P(1)}','parent_of',true),
    ('${T1}','${P(3)}','${P(1)}','parent_of',false),
    ('${T1}','${P(1)}','${P(2)}','spouse_of',false),
    ('${T1}','${P(2)}','${P(1)}','spouse_of',false),
    ('${T1}','${P(3)}','${P(4)}','parent_of',false);
  insert into tree_link_requests (from_person, to_person, requested_by, approved_by_source, approved_by_target) values ('${P(3)}','${P(4)}','${A}',true,true);
`)
const before = (await db.query(`select (select count(*)::int from family_trees) t, (select count(*)::int from persons) p`)).rows[0]
r0: {
  const x = await as(O, `select count(*)::int n from family_trees where id='${T1}'`)
  check('fixture: under Phase 1 policies a non-private tree was readable by anyone', Array.isArray(x) && x[0].n === 1, x)
}
await applyRest()
let r
r = (await db.query(`select (select count(*)::int from family_trees) t, (select count(*)::int from persons) p`)).rows[0]
check('every existing tree and person preserved', r.t === before.t && r.p === before.p, { before, r })
r = (await db.query(`select is_private from family_trees where id='${T1}'`)).rows[0]; check('formerly public trees become private', r.is_private === true, r)
r = await as(O, `select genealogy_tree('${T1}')`); check('outsiders can no longer read the formerly public tree', isErr(r), r)
r = await as(O, `select count(*) from family_trees`); check('the table itself is no longer directly readable', isErr(r), r)
r = (await db.query(`select linked_user_id from persons where id='${P(1)}'`)).rows[0]; check('owner’s own self-link preserved as a confirmed claim', r.linked_user_id === A, r)
r = (await db.query(`select status from genealogy_claims where person_id='${P(1)}'`)).rows[0]; check('…recorded as confirmed', r.status === 'confirmed', r)
r = (await db.query(`select linked_user_id from persons where id='${P(2)}'`)).rows[0]; check('owner-set links to other accounts are removed until consented', r.linked_user_id === null, r)
r = (await db.query(`select status, user_id from genealogy_claims where person_id='${P(2)}'`)).rows[0]
check('…and become a pending request for the account holder', r.status === 'pending_member' && r.user_id === B, r)
r = (await db.query(`select count(*)::int n from notifications where user_id='${B}' and kind='genealogy_claim'`)).rows[0]; check('account holder notified to confirm', r.n === 1, r)
r = (await db.query(`select role from tree_collaborators where tree_id='${T1}' and user_id='${B}'`)).rows[0]; check('collaborators with edit rights become editors', r.role === 'editor', r)
r = (await db.query(`select living_status from persons where id='${P(3)}'`)).rows[0]; check('deceased people keep their status', r.living_status === 'deceased', r)
r = (await db.query(`select living_status from persons where id='${P(1)}'`)).rows[0]; check('earlier “living” flags become unknown (treated as living)', r.living_status === 'unknown', r)
r = (await db.query(`select count(*)::int n from relationships where kind='parent_of' and person_a='${P(3)}' and person_b='${P(1)}'`)).rows[0]
check('exact duplicate relationships collapsed to one', r.n === 1, r)
r = (await db.query(`select count(*)::int n from relationships where kind='spouse_of'`)).rows[0]; check('reversed duplicate spouse rows collapsed to one', r.n === 1, r)
r = (await db.query(`select status from relationships where person_b='${P(4)}'`)).rows[0]; check('cross-tree relationships kept but disputed (excluded from calculations)', r.status === 'disputed', r)
r = (await db.query(`select status, approved_by_source, approved_by_target from tree_link_requests`)).rows[0]
check('unchecked link approvals reset: both owners must approve again', r.status === 'pending' && !r.approved_by_source && !r.approved_by_target, r)
r = (await db.query(`select count(*)::int n from genealogy_person_links`)).rows[0]; check('no cross-tree identity links created automatically', r.n === 0, r)
r = (await db.query(`select count(*)::int n from notifications where user_id='${A}' and kind='genealogy_tree'`)).rows[0]; check('tree owners notified about Kita Roots', r.n === 1, r)
r = (await db.query(`select name_keys from persons where id='${P(3)}'`)).rows[0]; check('search keys backfilled for existing records', r.name_keys.includes('old') && r.name_keys.includes('grandfater'), r)
r = await as(A, `select genealogy_tree('${T1}') v`); check('owner opens the migrated tree through the new functions', !isErr(r) && r[0].v.persons.length === 3, r)
finish()
