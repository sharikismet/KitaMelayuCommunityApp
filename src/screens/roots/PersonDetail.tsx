import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { BookOpen, History, Link2, Mail, Pencil, ShieldOff, Trash2, UserCheck } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { ReasonSheet, Select } from '@/components/ui/FormBits'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { Sheet } from '@/components/ui/Sheet'
import { useAsync } from '@/hooks/useAsync'
import { fmtDate, fullName, lifespan, SUBTYPE_LABEL } from '@/lib/genealogy'
import { rootsService, type Person, type PersonDetailData, type Relationship, type Revision, type Suggestion } from '@/services/roots'
import { CompareRecords, Reasons, RequestLinkSheet } from './records'
import { BranchMatches } from './BranchMatches'
import { RegisteredMemberPicker } from './RegisteredMemberPicker'
import { HistoryList, PersonForm, RelationshipSheet, SOURCE_KINDS } from './editors'
import { LifeBadge, Note, PersonAvatar, ReportButton, RootsKeyed, StatusBadge, useRun } from './shared'

export function PersonDetailPage() {
  return (
    <RootsKeyed>
      <PersonDetail />
    </RootsKeyed>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === '') return null
  return (
    <div className="flex gap-4 px-5 py-3">
      <p className="w-32 shrink-0 text-[0.64rem] font-semibold uppercase tracking-[0.18em] text-silver">{label}</p>
      <div className="min-w-0 flex-1 whitespace-pre-line text-sm text-pearl">{children}</div>
    </div>
  )
}

function PersonDetail() {
  const { treeId = '', personId = '' } = useParams()
  const nav = useNavigate()
  const run = useRun()
  const q = useAsync(() => rootsService.person(personId), [personId])
  const [edit, setEdit] = useState(false)
  const [rel, setRel] = useState<Relationship | null>(null)
  const [history, setHistory] = useState<Revision[] | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [findAccount,setFindAccount]=useState(false)
  const [email, setEmail] = useState('')
  const [request, setRequest] = useState<'correction' | 'removal' | 'restriction' | null>(null)
  const [cite, setCite] = useState(false)
  const [photo, setPhoto] = useState<string | null>(null)
  const d = q.data
  useEffect(() => {
    const item = d?.archive.find((a) => a.id === d.person.photo_item)
    if (!item?.file_path) return
    let alive = true
    void rootsService.signedUrls([item.file_path]).then((u) => alive && setPhoto(u[item.file_path!] ?? null))
    return () => {
      alive = false
    }
  }, [d])
  if (q.loading && !d) return (<><PageHeader title="Family member" /><Page className="py-6"><Skeleton className="h-64" /></Page></>)
  if (q.error || !d) return (<><PageHeader title="Family member" /><ErrorState message={q.error?.message} onRetry={q.reload} /></>)
  const p = d.person
  const role = d.role
  const canEdit = role !== 'viewer' && (!p.claimed || p.is_me || role === 'owner') && (!p.restricted || role === 'owner' || p.is_me)
  const persons = [p, ...d.relationships.map((r) => r.other!).filter(Boolean)]
  const describe = (r: PersonDetailData['relationships'][number]) => {
    const o = r.other!
    if (r.kind === 'parent_of') return r.a === p.id ? `${SUBTYPE_LABEL[r.subtype]} parent of ${fullName(o)}` : `${SUBTYPE_LABEL[r.subtype]} child of ${fullName(o)}`
    if (r.kind === 'spouse_of') return `${r.subtype === 'former_spouse' ? 'Former spouse' : 'Spouse'} of ${fullName(o)}`
    if (r.kind === 'sibling_of') return `${SUBTYPE_LABEL[r.subtype]}: ${fullName(o)}`
    return `${r.label}: ${fullName(o)}`
  }
  return (
    <>
      <PageHeader title={fullName(p)} right={canEdit ? <button aria-label="Edit" onClick={() => setEdit(true)} className="grid size-10 place-items-center rounded-full hover:bg-pearl/5"><Pencil className="size-4" /></button> : undefined} />
      <Page className="flex flex-col gap-7 py-6 pb-16">
        <div className="flex items-center gap-4">
          <PersonAvatar p={p} size={72} url={photo} />
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-semibold">{fullName(p)}</h1>
            <p className="text-sm text-silver">{lifespan(p)}</p>
            <div className="mt-2 flex flex-wrap gap-2"><LifeBadge p={p} />{p.is_me && <span className="rounded-pill border border-gold/40 px-2 py-0.5 text-[0.6rem] uppercase tracking-[0.12em] text-gold">Linked to you</span>}{p.restricted && <span className="rounded-pill border border-red-400/40 px-2 py-0.5 text-[0.6rem] uppercase tracking-[0.12em] text-red-300 light:text-red-700">Restricted{p.restricted_by ? ` by ${p.restricted_by}` : ''}</span>}</div>
          </div>
        </div>
        {p.protected && !p.full && <Note>This person may be living. You see only the details they or the tree owner authorised.</Note>}

        <Card className="divide-y divide-gunmetal">
          <Row label="Middle names">{p.middle_names}</Row>
          <Row label="Birth surname">{p.birth_surname}</Row>
          <Row label="Also known as">{p.alt_names?.join(', ')}</Row>
          <Row label="Gender">{p.gender && p.gender[0].toUpperCase() + p.gender.slice(1)}</Row>
          <Row label="Born">{[fmtDate(p.birth_year, p.birth_month, p.birth_day, p.birth_qual, p.birth_year_to), p.birth_place].filter(Boolean).join(' · ')}</Row>
          <Row label="Died">{p.living_status === 'deceased' ? [fmtDate(p.death_year, p.death_month, p.death_day, p.death_qual, p.death_year_to), p.death_place].filter(Boolean).join(' · ') || 'Date not recorded' : null}</Row>
          <Row label="Burial">{p.burial_place}</Row>
          <Row label="Residence">{p.residence_country}</Row>
          <Row label="Ancestral home">{[p.ancestral_village, p.ancestral_district, p.ancestral_country].filter(Boolean).join(', ') || p.ancestral_place}</Row>
          <Row label="Occupation">{p.occupation}</Row>
          <Row label="Education">{p.education}</Row>
          <Row label="Languages">{p.languages?.join(', ')}</Row>
          <Row label="Biography">{p.biography}</Row>
          <Row label="Historical notes">{p.notes}</Row>
        </Card>

        {role==='owner'&&!p.restricted&&<BranchMatches key={'surname:'+p.id+':'+p.version} tree={treeId} person={p}/>}
        {role==='owner'&&!p.restricted&&(p.living_status==='deceased'?<AncestorMatches key={p.id+':'+p.version} person={p}/>:!p.minor&&!p.is_me&&!p.claimed&&!d.claim?<MemberMatches key={p.id+':'+p.version} person={p} onChanged={q.reload}/>:null)}
        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Relationships</h2>
          <Card className="divide-y divide-gunmetal">
            {d.relationships.length === 0 && <p className="px-5 py-4 text-sm text-silver">No relationships recorded.</p>}
            {d.relationships.map((r) => (
              <div key={r.id} className="flex items-center gap-3 px-5 py-3">
                <Link to={`/roots/trees/${treeId}/people/${r.other!.id}`} className="min-w-0 flex-1 text-sm text-pearl hover:text-gold">{describe(r)}</Link>
                <StatusBadge status={r.status} />
                <button onClick={() => setRel(r)} className="text-xs text-gold">{role === 'viewer' ? 'View' : 'Edit'}</button>
              </div>
            ))}
          </Card>
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between px-1">
            <h2 className="text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Sources</h2>
            {role !== 'viewer' && <button onClick={() => setCite(true)} className="text-xs text-gold">Attach source</button>}
          </div>
          <Card className="divide-y divide-gunmetal">
            {d.sources.length === 0 && <p className="px-5 py-4 text-sm text-silver">No sources attached. Family records, registers, letters, photographs and oral histories all count.</p>}
            {d.sources.map((s) => (
              <div key={s.citation_id} className="flex items-start gap-3 px-5 py-3">
                <BookOpen className="mt-0.5 size-4 text-gold" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-pearl">{s.title}</p>
                  <p className="text-xs text-silver">{SOURCE_KINDS.find(([k]) => k === s.kind)?.[1]}{s.citation ? ` · ${s.citation}` : ''}</p>
                </div>
                {role !== 'viewer' && <button className="text-xs text-silver hover:text-pearl" onClick={() => run(() => rootsService.uncite(s.citation_id), 'Source detached').then(q.reload)}>Detach</button>}
              </div>
            ))}
          </Card>
        </section>

        {(d.archive.length > 0 || d.events.length > 0) && (
          <section className="grid gap-4 sm:grid-cols-2">
            <Card className="p-5">
              <h3 className="text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-gold">Heritage archive</h3>
              <ul className="mt-3 flex flex-col gap-2 text-sm">{d.archive.map((a) => <li key={a.id}><Link className="hover:text-gold" to={`/roots/archive?tree=${treeId}&item=${a.id}`}>{a.title}</Link></li>)}{!d.archive.length && <li className="text-silver">Nothing linked yet.</li>}</ul>
            </Card>
            <Card className="p-5">
              <h3 className="text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-gold">Life events</h3>
              <ul className="mt-3 flex flex-col gap-2 text-sm">{d.events.map((e) => <li key={e.id}>{fmtDate(e.year, null, null, e.qual) || 'Undated'} · {e.title}</li>)}{!d.events.length && <li className="text-silver">No events yet.</li>}</ul>
            </Card>
          </section>
        )}

        {d.connections.length > 0 && (
          <section>
            <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Connected family trees</h2>
            <Card className="divide-y divide-gunmetal">
              {d.connections.map((c) => (
                <Link key={c.id} to="/roots/connections?tab=confirmed" className="flex items-center gap-3 px-5 py-3 hover:bg-pearl/[0.03]">
                  <Link2 className="size-4 text-gold" />
                  <span className="min-w-0 flex-1 text-sm">{fullName(c.other)} in “{c.other_tree}”</span>
                  <span className="text-[0.66rem] uppercase tracking-[0.12em] text-silver">{c.status}</span>
                </Link>
              ))}
            </Card>
          </section>
        )}

        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Account link</h2>
          <Card className="flex flex-col gap-3 p-5">
            {d.claim ? (
              <>
                <p className="text-sm text-pearl">
                  {d.claim.status === 'confirmed' ? `Linked to ${d.claim.mine ? 'your account' : d.claim.member_name ?? 'a member’s account'}` : d.claim.status === 'pending_owner' ? 'Waiting for the tree owner to approve the link' : 'Waiting for the member to confirm it is them'}
                </p>
                {(d.claim.mine || role === 'owner') && <Button size="sm" variant="outline" className="self-start" onClick={() => run(() => rootsService.revokeClaim(d.claim!.id), 'Link removed').then(q.reload)}>{d.claim.status === 'confirmed' ? 'Remove link' : 'Cancel request'}</Button>}
              </>
            ) : p.living_status === 'deceased' ? (
              <p className="text-sm text-silver">Deceased ancestors are not linked to accounts.</p>
            ) : (
              <>
                <p className="text-sm text-silver">A link connects a living person’s record to their own Kita Melayu account — only with their consent and the owner’s approval. It is not proof of ancestry.</p>
                <div className="flex flex-wrap gap-2">
                  {!p.minor && <Button size="sm" variant="outline" icon={<UserCheck className="size-3.5" />} onClick={() => run(() => rootsService.claim(p.id), role === 'owner' ? 'Linked to your account' : 'Request sent to the tree owner').then(q.reload)}>This is me</Button>}
                  {role === 'owner' && !p.minor && <Button size="sm" variant="ghost" icon={<Mail className="size-3.5" />} onClick={() => setInviteOpen(true)}>Ask a member to confirm</Button>}
                  {role==='owner'&&!p.minor&&!p.restricted&&<Button size="sm" variant="outline" onClick={()=>setFindAccount(v=>!v)}>Find registered account</Button>}
                </div>
                {findAccount&&role==='owner'&&<RegisteredMemberPicker initial={p.birth_surname||p.surname||''} onSelect={m=>{if(confirm('Ask '+m.name+' to confirm this existing record is theirs?'))void run(()=>rootsService.inviteSelectedMember(p.id,m.id),'Confirmation request sent').then(ok=>{if(ok){setFindAccount(false);q.reload()}})}}/>}
              </>
            )}
          </Card>
        </section>

        {(p.is_me || (role === 'owner' && d.requests?.length)) && (
          <section>
            <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Requests about this record</h2>
            <Card className="flex flex-col gap-3 p-5">
              {p.is_me && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setRequest('correction')}>Request a correction</Button>
                  <Button size="sm" variant="outline" onClick={() => setRequest('removal')}>Request removal</Button>
                  {p.restricted_by === 'subject' ? (
                    <Button size="sm" variant="ghost" icon={<ShieldOff className="size-3.5" />} onClick={() => run(() => rootsService.subjectUnrestrict(p.id), 'Restriction lifted').then(q.reload)}>Lift my restriction</Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setRequest('restriction')}>Restrict my record now</Button>
                  )}
                </div>
              )}
              {d.requests?.map((r) => (
                <div key={r.id} className="rounded-2xl border border-gunmetal px-4 py-3">
                  <p className="text-sm capitalize text-pearl">{r.kind} · <span className="text-silver">{r.status}</span></p>
                  {r.details && <p className="mt-1 text-xs text-silver">{r.details}</p>}
                  {r.response && <p className="mt-1 text-xs text-pearl">Response: {r.response}</p>}
                  {role === 'owner' && r.status === 'open' && !p.is_me && (
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" onClick={() => run(() => rootsService.resolveSubjectRequest(r.id, true, r.kind === 'removal' ? 'Removed as requested' : 'Done'), 'Request accepted').then(() => (r.kind === 'removal' ? nav(`/roots/trees/${treeId}`) : q.reload()))}>Accept{r.kind === 'removal' ? ' and remove' : ''}</Button>
                      <Button size="sm" variant="outline" onClick={() => run(() => rootsService.resolveSubjectRequest(r.id, false, 'Declined by the owner'), 'Request declined').then(q.reload)}>Decline</Button>
                    </div>
                  )}
                </div>
              ))}
            </Card>
          </section>
        )}

        <div className="flex flex-wrap items-center gap-4">
          {role !== 'viewer' && (
            <Button size="sm" variant="ghost" icon={<History className="size-3.5" />} onClick={() => rootsService.history(p.id).then(setHistory).catch(() => setHistory([]))}>
              History ({d.revisions})
            </Button>
          )}
          {canEdit && (
            <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => window.confirm(`Delete ${fullName(p)} from this tree? Their relationships are removed too; the change stays in the revision history.`) && run(() => rootsService.deletePerson(p.id, p.version), 'Record deleted').then((ok) => ok && nav(`/roots/trees/${treeId}`))}>
              Delete record
            </Button>
          )}
          <ReportButton type="person" target={p.id} />
        </div>
        {history && <HistoryList items={history} />}
      </Page>

      <PersonForm open={edit} onClose={() => setEdit(false)} tree={treeId} role={role} person={p} onSaved={() => q.reload()} />
      <RelationshipSheet open={!!rel} onClose={() => setRel(null)} rel={rel} role={role} persons={persons} tree={treeId} onChanged={q.reload} />
      <Sheet open={inviteOpen} onClose={() => setInviteOpen(false)} title="Ask a member to confirm this record">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-silver">If the address belongs to a Kita Melayu member, they’ll be asked “Is this you?”. Nothing is linked unless they accept. We never confirm whether an address has an account.</p>
          <Field label="Their email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button block onClick={() => run(() => rootsService.inviteClaim(p.id, email), 'If they are a member, they’ve been asked').then((ok) => ok && (setInviteOpen(false), setEmail('')))}>Send request</Button>
        </div>
      </Sheet>
      <ReasonSheet
        open={!!request}
        onClose={() => setRequest(null)}
        title={request === 'restriction' ? 'Restrict my record' : request === 'removal' ? 'Request removal' : 'Request a correction'}
        description={request === 'restriction' ? 'Your details are hidden from collaborators and excluded from discovery and comparisons immediately. The owner is notified.' : 'The tree owner will be notified and can respond. You can also report the record to moderators.'}
        label="Details"
        required={request !== 'restriction'}
        confirm="Send"
        onConfirm={async (note) => {
          await rootsService.subjectRequest(p.id, request!, note)
          q.reload()
        }}
      />
      <CiteSheet open={cite} onClose={() => setCite(false)} tree={treeId} person={p.id} onDone={q.reload} />
    </>
  )
}

function CiteSheet({ open, onClose, tree, person, onDone }: { open: boolean; onClose: () => void; tree: string; person: string; onDone: () => void }) {
  const sources = useAsync(() => (open ? rootsService.sources(tree) : Promise.resolve([])), [open, tree])
  const [src, setSrc] = useState('')
  const [n, setN] = useState({ title: '', kind: 'family_record', citation: '', shareable: false })
  const run = useRun()
  return (
    <Sheet open={open} onClose={onClose} title="Attach a source">
      <div className="flex flex-col gap-4">
        {!!sources.data?.length && <Select label="Existing source" value={src} onChange={setSrc} placeholder="Create a new source" options={sources.data.map((s) => s.id)} labels={Object.fromEntries(sources.data.map((s) => [s.id, s.title]))} />}
        {!src && (
          <>
            <Field label="Title" value={n.title} onChange={(e) => setN({ ...n, title: e.target.value })} />
            <Select label="Kind" value={n.kind} onChange={(kind) => setN({ ...n, kind })} placeholder="Kind" options={SOURCE_KINDS.map(([k]) => k)} labels={Object.fromEntries(SOURCE_KINDS)} />
            <Field label="Reference or citation" value={n.citation} onChange={(e) => setN({ ...n, citation: e.target.value })} />
            <label className="flex items-start gap-3 text-sm text-silver"><input type="checkbox" className="mt-1 accent-[var(--km-gold)]" checked={n.shareable} onChange={(e) => setN({ ...n, shareable: e.target.checked })} />Allow this source title to be used as matching evidence for discoverable ancestors</label>
          </>
        )}
        <Button block onClick={() => run(async () => { const id = src || (await rootsService.saveSource(tree, null, n)); await rootsService.cite(id, 'person', person) }, 'Source attached').then((ok) => ok && (onDone(), onClose()))}>Attach</Button>
      </div>
    </Sheet>
  )
}

function MemberMatches({person,onChanged}:{person:Person;onChanged:()=>void}){
  const q=useAsync(()=>rootsService.memberCandidates(person.id),[person.id,person.version])
  const run=useRun()
  return <Card className="flex flex-col gap-3 p-5">
    <h2 className="text-sm font-medium text-gold">Possible Kita account matches</h2>
    <p className="text-xs text-silver">Searches discoverable members with the same full name or birth surname. A matching name is not identity proof.</p>
    {q.loading&&<Skeleton className="h-12"/>}
    {q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    {!q.loading&&!q.error&&q.data?.length===0&&<p className="text-xs text-silver">No discoverable matching accounts. You can still ask a member to confirm using their known email.</p>}
    {!q.loading&&!q.error&&q.data?.map(m=><div key={m.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-gunmetal p-3"><Link to={'/members/'+m.id} className="min-w-0 flex-1 break-words text-sm">{m.name}</Link><Button size="sm" variant="outline" onClick={()=>{if(confirm('Ask '+m.name+' to confirm this family record is theirs?'))void run(()=>rootsService.inviteClaimMember(person.id,m.id),'Confirmation request sent').then(ok=>{if(ok)onChanged()})}}>Ask to confirm</Button></div>)}
  </Card>
}

function AncestorMatches({person}:{person:Person}){
  const q=useAsync(()=>rootsService.suggestions().then(rows=>rows.filter(s=>s.mine.id===person.id)),[person.id,person.version])
  const [req,setReq]=useState<Suggestion|null>(null)
  const surnames=[...new Set([person.surname,person.birth_surname].filter((v):v is string=>!!v))]
  return <Card className="flex flex-col gap-3 p-5">
    <h2 className="text-sm font-medium text-gold">Potential shared ancestors</h2>
    <p className="text-xs text-silver">Compare records with other families. Surname similarities alone do not establish a relationship.</p>
    {q.loading&&<Skeleton className="h-12"/>}
    {q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    {!q.loading&&!q.error&&q.data?.length===0&&<p className="text-xs text-silver">No suggested historical matches yet.</p>}
    {!q.loading&&!q.error&&q.data?.map(s=><div key={s.id} className="flex flex-col gap-3 rounded-xl border border-gunmetal p-3"><CompareRecords mine={person} theirs={s.candidate}/><Reasons reasons={s.reasons} strength={s.strength}/>{!s.request_status||['declined','cancelled'].includes(s.request_status)?<Button size="sm" variant="outline" onClick={()=>setReq(s)}>Request connection</Button>:<p className="text-xs text-silver">Request: {s.request_status}</p>}</div>)}
    <div className="flex flex-wrap gap-2">{surnames.map(name=><Link key={name} to={'/roots/discover?tab=directory&surname='+encodeURIComponent(name)}><Button size="sm" variant="outline">Search {name} families</Button></Link>)}</div>
    <RequestLinkSheet open={!!req} candidate={req?.candidate??null} defaultFrom={person} onClose={()=>setReq(null)} onSent={q.reload}/>
  </Card>
}
