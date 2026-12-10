import { useState } from 'react'
import { Link } from 'react-router'
import { rootsService, type DirectoryBranch } from '@/services/roots'
import { BranchCard } from './BranchMatches'
import { Field } from '@/components/ui/Field'
import { Button } from '@/components/ui/Button'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { communityService, type MemberCard } from '@/services/community'
import { PublicSocialLinks } from '@/screens/community/MemberSocialLinks'

export function splitMemberName(name:string){
  const parts=name.trim().split(/\s+/).filter(Boolean)
  return {given_name:parts[0]??'',middle_names:parts.length>2?parts.slice(1,-1).join(' '):'',surname:parts.length>1?parts[parts.length-1]:''}
}

export function RegisteredMemberPicker({onSelect,initial=''}:{onSelect:(member:MemberCard)=>void;initial?:string}){
  const [query,setQuery]=useState(initial),[term,setTerm]=useState(initial.trim()),[selected,setSelected]=useState<MemberCard|null>(null)
  const q=useAsync(()=>term.length>=2?communityService.discover(term):Promise.resolve([] as MemberCard[]),[term])
  const branches=useAsync(()=>term.length>=2?rootsService.directoryBranches(term):Promise.resolve([] as DirectoryBranch[]),[term])
  return <Card className="flex min-w-0 flex-col gap-3 p-4">
    <p className="text-sm font-medium text-gold">Find members and family branches</p>
    <div className="flex flex-col gap-2"><Field label="Search member name or surname" value={query} onChange={e=>setQuery(e.target.value)} maxLength={120}/>
      <Button type="button" size="sm" variant="outline" disabled={query.trim().length<2} onClick={()=>{setSelected(null);if(term===query.trim()){q.reload();branches.reload()}else setTerm(query.trim())}}>Search members and families</Button></div>
    {q.loading&&term&&<Skeleton className="h-12"/>}{q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    {!q.loading&&!q.error&&term&&q.data?.length===0&&<p className="text-xs text-silver">No discoverable members found.</p>}
    {!q.loading&&!q.error&&q.data?.map(m=><div key={m.id} className="rounded-xl border border-gunmetal p-3"><p className="break-words text-sm font-medium">{m.name}</p><p className="text-xs text-silver">{[m.headline,m.district].filter(Boolean).join(' · ')}</p><Button type="button" size="sm" variant="ghost" onClick={()=>setSelected(m)}>View limited profile</Button></div>)}
    {branches.error&&<ErrorState message={branches.error.message} onRetry={branches.reload}/>}
    {branches.loading&&term&&<Skeleton className="h-12"/>}
    {!branches.loading&&!branches.error&&!!branches.data?.length&&<><p className="text-sm font-medium text-gold">Matching family branches</p>{branches.data.map(b=><BranchCard key={b.id} branch={b}/>)}</>}
    {term.length>=2&&<Link className="text-xs text-gold" to={'/roots/discover?tab=directory&surname='+encodeURIComponent(term)}>See all shared family records</Link>}
    {selected&&<LimitedMemberProfile key={selected.id} member={selected} onSelect={()=>{onSelect(selected);setSelected(null)}}/>}
    <p className="text-xs text-silver">Shared family branches and discoverable community accounts are separate results. Choosing an account requests confirmation; it does not prove a relationship.</p>
  </Card>
}
function LimitedMemberProfile({member,onSelect}:{member:MemberCard;onSelect:()=>void}){
  const q=useAsync(()=>communityService.member(member.id),[member.id])
  return <div className="rounded-xl border border-gold/40 p-4">
    {q.loading?<Skeleton className="h-16"/>:q.error?<ErrorState message={q.error.message} onRetry={q.reload}/>:q.data&&<>
      <p className="text-sm font-semibold">{q.data.name}</p>
      <p className="mt-1 text-xs text-silver">{[q.data.headline,q.data.district].filter(Boolean).join(' · ')}</p>
      {q.data.bio&&<p className="mt-2 break-words text-xs text-silver">{q.data.bio}</p>}
      <PublicSocialLinks member={member.id}/>
      <Button type="button" size="sm" className="mt-3" onClick={onSelect}>Select this member</Button>
    </>}
  </div>
}
