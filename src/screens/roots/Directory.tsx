import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Search, GitBranch } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { fullName, lifespan, layoutTree } from '@/lib/genealogy'
import { TreeCanvas } from './TreeCanvas'
import { rootsService, type DirectoryRecord, type DirectoryBranch, type Person, type PublicRecord, type HistoricalTree, type Relationship } from '@/services/roots'
import { RequestLinkSheet } from './records'
import { BranchCard } from './BranchMatches'
import { Note, RootsKeyed } from './shared'

export function DirectorySearch(){
  const [params]=useSearchParams()
  const [surname,setSurname]=useState(params.get('surname')??'')
  const [submitted,setSubmitted]=useState(params.get('surname')?.trim()??'')
  const [attempt,setAttempt]=useState(0)
  const q=useAsync(()=>submitted.length>=2?rootsService.directorySearch(submitted):Promise.resolve([] as DirectoryRecord[]),[submitted,attempt])
  const branches=useAsync(()=>submitted.length>=2?rootsService.directoryBranches(submitted):Promise.resolve([] as DirectoryBranch[]),[submitted,attempt])
  return <div className="flex flex-col gap-4">
    <Note>Find shared family branches by name, current surname or maiden surname. A surname match is not proof that two people are related.</Note>
    <form className="flex flex-col gap-3" onSubmit={e=>{e.preventDefault();setSubmitted(surname.trim());setAttempt(v=>v+1)}}>
      <Field label="Search surname or maiden surname" value={surname} maxLength={80} onChange={e=>setSurname(e.target.value)} placeholder="e.g. Kassim"/>
      <Button type="submit" icon={<Search className="size-4"/>} disabled={surname.trim().length<2} loading={(q.loading||branches.loading)&&submitted.length>=2}>Search families</Button>
    </form>
    {submitted.length>=2&&<Link to={'/connections?q='+encodeURIComponent(submitted)}><Button size="sm" variant="outline">Find registered {submitted} members</Button></Link>}
    {branches.error&&<ErrorState message={branches.error.message} onRetry={branches.reload}/>}
    {branches.loading&&submitted.length>=2&&<Skeleton className="h-20"/>}
    {!branches.loading&&!branches.error&&!!branches.data?.length&&<><p className="text-sm font-medium text-gold">Shared family branches</p>{branches.data.map(b=><BranchCard key={b.id} branch={b}/>)}</>}
    {q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    {q.loading&&submitted.length>=2&&<Skeleton className="h-32 rounded-card"/>}
    {!q.loading&&!q.error&&!branches.loading&&!branches.error&&submitted.length>=2&&q.data?.length===0&&branches.data?.length===0&&<EmptyState title="No shared family branches found" body="Ask the other family to turn on both Share family branch and Community discovery in their tree settings. You can still search registered members by surname."/>}
    {!q.loading&&!q.error&&q.data?.map(r=><Card key={r.id} className="flex flex-col gap-3 p-5">
      <div><p className="font-medium">{fullName(r)}</p><p className="text-xs text-silver">{lifespan({...r,living_status:r.living_status??'deceased'})}</p>{r.birth_surname&&<p className="text-xs text-silver">Birth surname: {r.birth_surname}</p>}</div>
      <p className="flex items-center gap-2 text-sm text-gold"><GitBranch className="size-4"/>{r.family}</p>
      <Link to={'/roots/directory/'+r.directory_tree_id}><Button size="sm" variant="outline">View family branch</Button></Link>
    </Card>)}
  </div>
}

export function HistoricalTreePage(){return <RootsKeyed><HistoricalTree/></RootsKeyed>}
function HistoricalTree(){
  const {treeId=''}=useParams()
  const [params]=useSearchParams()
  const q=useAsync(()=>rootsService.directoryPreview(treeId),[treeId])
  const [candidate,setCandidate]=useState<PublicRecord|null>(null)
  const own=useAsync(async()=>{
    if(!candidate)return []
    const trees=(await rootsService.trees()).filter(t=>t.role==='owner'&&t.id!==treeId)
    const people:Person[]=[]
    for(const t of trees)people.push(...(await rootsService.tree(t.id)).persons.filter(p=>p.living_status==='deceased'&&!p.restricted).map(p=>({...p,tree_name:t.name})))
    return people
  },[candidate?.id,treeId])
  if(q.loading)return <><PageHeader title="Shared family tree"/><Page className="py-6"><Skeleton className="h-48"/></Page></>
  if(q.error||!q.data)return <><PageHeader title="Shared family tree"/><Page className="py-6"><ErrorState message={q.error?.message} onRetry={q.reload}/></Page></>
  const tree=q.data,byId=new Map(tree.persons.map(p=>[p.id,p]))
  const describe=(r:typeof tree.relationships[number],id:string)=>{
    const other=byId.get(r.a===id?r.b:r.a)
    if(!other)return ''
    const relation=r.kind==='parent_of'?(r.a===id?'Child':'Parent'):r.kind==='spouse_of'?'Spouse':r.kind==='sibling_of'?'Sibling':'Relative'
    return relation+': '+fullName(other)
  }
  return <><PageHeader title={tree.name}/><Page className="flex flex-col gap-5 py-6 pb-16">
    <Card gold className="p-5"><h1 className="font-display text-xl font-semibold">{tree.name}</h1><p className="mt-2 text-sm text-silver">Shared family branch</p><Note>Read-only. Shows up to 200 shared deceased records and living adults who confirmed their account and opted into sharing. Only confirmed relationships between visible people are shown. Private records and files stay hidden.</Note>{tree.contact_member_id&&<Link to={'/members/'+tree.contact_member_id}><Button size="sm" variant="outline" className="mt-3">Contact family owner</Button></Link>}</Card>
    {!tree.persons.length&&<EmptyState title="No shared family records yet" body="Contact the family owner to compare records or request viewer access. Living adults can confirm their accounts and enable branch sharing. A surname alone does not link trees."/>}
    {!!tree.persons.length&&<SharedBranchGraph tree={tree} focus={params.get('person')}/>}
    {tree.persons.map(p=><Card key={p.id} className="flex flex-col gap-3 p-5">
      <div><p className="font-medium">{fullName(p)}</p><p className="text-xs text-silver">{lifespan({...p,living_status:p.living_status??'deceased'})}</p>{p.birth_surname&&<p className="text-xs text-silver">Birth surname: {p.birth_surname}</p>}</div>
      {!!p.ancestral_village&&<p className="text-xs text-silver">{[p.ancestral_village,p.ancestral_district].filter(Boolean).join(', ')}</p>}
      {tree.relationships.filter(r=>r.a===p.id||r.b===p.id).map((r,i)=><p key={i} className="text-xs text-silver">{describe(r,p.id)}</p>)}
      {p.living_status!=='living'?<Button size="sm" variant="outline" className="self-start" onClick={()=>setCandidate(p)}>Request connection</Button>:<p className="text-xs text-gold">Confirmed account · shared by the member</p>}
    </Card>)}
    {candidate&&own.loading&&<Skeleton className="h-20"/>}
    {candidate&&own.error&&<ErrorState message={own.error.message} onRetry={own.reload}/>}
    {candidate&&!own.loading&&!own.error&&!own.data?.length&&<Card className="p-4 text-sm text-silver">Add the matching deceased ancestor to your own family tree first. <Button size="sm" variant="ghost" onClick={()=>setCandidate(null)}>Close</Button></Card>}
    <RequestLinkSheet open={!!candidate&&!own.loading&&!own.error&&!!own.data?.length} candidate={candidate} fromOptions={own.data??[]} onClose={()=>setCandidate(null)} onSent={()=>setCandidate(null)}/>
  </Page></>
}

function SharedBranchGraph({tree,focus}:{tree:HistoricalTree;focus:string|null}){
  const [selected,setSelected]=useState<string|null>(null)
  const start=tree.persons.some(p=>p.id===focus)?focus:tree.persons[0]?.id??null
  const layout=useMemo(()=>{
    const people:Person[]=tree.persons.map(p=>({...p,tree_id:tree.id,gender:p.gender??null,living_status:p.living_status??'deceased',protected:p.living_status==='living',minor:false,restricted:false,claimed:p.living_status==='living',is_me:false,discoverable:true,full:false,version:0}))
    const edges:Relationship[]=tree.relationships.map((r,i)=>({...r,id:'shared:'+i,tree_id:tree.id,label:null,start_year:null,end_year:null,notes:null,dispute_note:null,version:0,created_at:'',confirmed_at:null,sources:0}))
    return layoutTree(people,edges,{focus:start})
  },[tree,start])
  const person=tree.persons.find(p=>p.id===selected)
  return <Card className="overflow-hidden">
    <div className="p-4"><p className="text-sm font-medium text-gold">Shared family tree</p><p className="mt-1 text-xs text-silver">Only permitted records and confirmed relationships are drawn. Pinch to zoom or tap a person.</p></div>
    <div className="h-[24rem]"><TreeCanvas layout={layout} selected={selected} highlight={null} relationOf={()=>null} connected={new Set()} collapsed={new Set()} horizontal={false} onSelect={setSelected} focusKey={null} fitKey={0}/></div>
    {person&&<p className="border-t border-gunmetal p-4 text-sm">{fullName(person)} · {lifespan({...person,living_status:person.living_status??'deceased'})}</p>}
  </Card>
}
