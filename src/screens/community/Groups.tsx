import { CapturePhotoButton } from '@/components/ui/CapturePhotoButton'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Lock, MessageCircle, Plus, ShieldCheck, Users } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Select, Segmented } from '@/components/ui/FormBits'
import { Avatar, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { useAsync } from '@/hooks/useAsync'
import { communityService, type Group } from '@/services/community'
import { Composer, FeedList } from './Feed'

const categoryLabels:Record<string,string>={family:'Families',alumni:'Alumni',sports:'Sports',district:'Districts',interest:'Interests',activity:'Activities'}
function GroupCard({g}:{g:Group}){return <Link to={`/groups/${g.id}`}><Card className="flex h-full items-center gap-4 p-5 transition-colors hover:border-gold/40"><div className="grid size-12 shrink-0 place-items-center rounded-2xl border border-gunmetal bg-obsidian"><Users className="size-5 text-gold"/></div><div className="min-w-0 flex-1"><p className="font-medium">{g.name}</p><p className="mt-1 line-clamp-2 text-xs text-silver">{g.description||categoryLabels[g.category]}</p><p className="mt-2 text-[0.68rem] text-gold">{g.members} members · {g.privacy}</p></div></Card></Link>}

export function GroupsPage(){
  const q=useAsync(()=>communityService.groups(),[]),[mine,setMine]=useState(false)
  const shown=q.data?.filter(g=>!mine||g.my_status)??[]
  return <><PageHeader title="Community groups"/><Page className="py-8"><div className="flex items-center justify-between"><div><p className="text-sm text-silver">Families, alumni, sports, districts and shared interests.</p><p className="mt-1 text-xs text-silver">Separate from registered organisations and Family Roots.</p></div><Link to="/groups/new"><Button size="sm" icon={<Plus className="size-4"/>}>Create</Button></Link></div>
    <div className="mt-6 flex gap-2"><Button size="sm" variant={mine?'ghost':'outline'} onClick={()=>setMine(false)}>Discover</Button><Button size="sm" variant={mine?'outline':'ghost'} onClick={()=>setMine(true)}>My groups</Button></div>
    {q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}<div className="mt-5 grid gap-3 sm:grid-cols-2">{q.loading&&[1,2,3,4].map(x=><Skeleton key={x} className="h-32 rounded-card"/>)}{shown.map(g=><GroupCard key={g.id} g={g}/>)}</div>
    {!q.loading&&!shown.length&&<EmptyState title={mine?'You have not joined a group':'No groups yet'} body="Create a welcoming space for your community."/>}
  </Page></>
}

export function GroupCreate(){
  const nav=useNavigate(),toast=useToast(),[f,setF]=useState({name:'',category:'interest',description:'',privacy:'open'}),[busy,setBusy]=useState(false)
  const submit=async()=>{setBusy(true);try{const id=await communityService.createGroup(f.name,f.category,f.description,f.privacy);toast('Group created');nav(`/groups/${id}`)}catch(e){toast((e as Error).message)}finally{setBusy(false)}}
  return <><PageHeader title="Create group"/><Page className="max-w-2xl py-8"><Card gold className="flex flex-col gap-5 p-6"><Field label="Group name" value={f.name} onChange={e=>setF({...f,name:e.target.value})}/><Select label="Category" value={f.category} onChange={category=>setF({...f,category})} options={Object.keys(categoryLabels)} labels={categoryLabels} placeholder="Choose category"/><TextArea label="Description" value={f.description} onChange={description=>setF({...f,description})} rows={4}/><Segmented label="Access" value={f.privacy} onChange={privacy=>setF({...f,privacy})} options={[[ 'open','Open'],['private','Private'],['invitation','Invite only']]}/><p className="text-xs leading-relaxed text-silver">Group roles stay within this group and grant no organisation, genealogy or Matrimony access.</p><Button loading={busy} disabled={f.name.trim().length<3} onClick={submit}>Create group</Button></Card></Page></>
}

export function GroupDetail(){
  const {id=''}=useParams(),nav=useNavigate(),toast=useToast(),q=useAsync(()=>communityService.group(id),[id]),[version,setVersion]=useState(0)
  if(q.loading)return <Page className="py-12"><Skeleton className="h-56 rounded-card"/></Page>
  if(q.error||!q.data)return <><PageHeader title="Group"/><ErrorState message={q.error?.message} onRetry={q.reload}/></>
  const g=q.data,active=g.my_status==='active',manager=['owner','administrator','moderator'].includes(g.my_role??'')
  const join=async()=>{try{if(g.my_status==='invited')await communityService.respondGroup(id,true);else await communityService.joinGroup(id);q.reload();toast(g.privacy==='open'?'Welcome to the group':'Request sent')}catch(e){toast((e as Error).message)}}
  return <><PageHeader title={g.name}/><Page className="py-8"><Card gold className="p-6"><p className="text-[0.65rem] uppercase tracking-[0.2em] text-gold">{categoryLabels[g.category]} · {g.privacy}</p><h1 className="mt-2 text-2xl font-semibold">{g.name}</h1><p className="mt-3 text-sm leading-relaxed text-silver">{g.description}</p><div className="mt-5 flex flex-wrap items-center gap-3 text-xs text-silver"><span>{g.members} members</span>{g.my_role&&<span className="rounded-pill border border-gold/30 px-3 py-1 text-gold">{g.my_role}</span>}</div><div className="mt-6 flex flex-wrap gap-2">{!active&&<Button size="sm" onClick={join}>{g.my_status==='invited'?'Accept invitation':g.my_status==='pending'?'Request pending':'Join group'}</Button>}{active&&<Button size="sm" variant="outline" icon={<MessageCircle className="size-4"/>} onClick={async()=>nav(`/messages/community/${await communityService.groupConversation(id)}`)}>Group chat</Button>}{manager&&<Link to={`/groups/${id}/manage`}><Button size="sm" variant="ghost" icon={<ShieldCheck className="size-4"/>}>Manage</Button></Link>}</div></Card>
    {active?<div className="mt-6 flex flex-col gap-4"><Composer group={id} manager={manager} onDone={()=>setVersion(v=>v+1)}/><div key={version} className="flex flex-col gap-4"><FeedList group={id}/></div></div>:<EmptyState icon={<Lock className="size-5"/>} title="Members-only group feed" body="Join or receive approval to see posts and group conversations."/>}
  </Page></>
}

export function GroupManage(){
  const {id=''}=useParams(),toast=useToast(),nav=useNavigate(),g=useAsync(()=>communityService.group(id),[id]),m=useAsync(()=>communityService.groupMembers(id),[id]),discover=useAsync(()=>communityService.discover(),[])
  const [description,setDescription]=useState(''),[privacy,setPrivacy]=useState('private'),[cover,setCover]=useState<File|null>(null)
  useEffect(()=>{if(g.data){setDescription(g.data.description);setPrivacy(g.data.privacy)}},[g.data])
  if(g.error||m.error)return <ErrorState message={(g.error??m.error)?.message}/>
  return <><PageHeader title="Manage group"/><Page className="flex flex-col gap-6 py-8"><Card className="flex flex-col gap-4 p-5"><TextArea label="Description" value={description} onChange={setDescription} rows={3}/><Segmented label="Access" value={privacy} onChange={setPrivacy} options={[[ 'open','Open'],['private','Private'],['invitation','Invite only']]}/><label className="text-xs text-silver">Cover image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setCover(e.target.files?.[0]??null)} className="mt-2 block w-full text-xs"/></label><CapturePhotoButton onPhoto={setCover}/>{cover&&<p className="break-all text-xs text-silver">{cover.name}</p>}<Button size="sm" onClick={async()=>{const path=cover?await communityService.uploadGroup(cover):undefined;await communityService.updateGroup(id,description,privacy,path);toast('Group details saved');g.reload()}}>Save details</Button></Card>
    <section><h2 className="mb-3 text-sm font-semibold">Members & requests</h2><Card className="divide-y divide-gunmetal">{m.loading&&<Skeleton className="m-5 h-24"/>}{m.data?.map(x=><div key={x.id} className="flex items-center gap-3 p-4"><Avatar initials={x.name.split(' ').map(y=>y[0]).slice(0,2).join('')} size={40}/><div className="min-w-0 flex-1"><p className="text-sm">{x.name}</p><p className="text-xs text-silver">{x.role} · {x.status}</p></div>{x.status==='pending'?<><Button size="sm" onClick={async()=>{await communityService.reviewGroupMember(id,x.id,true);m.reload()}}>Accept</Button><Button size="sm" variant="ghost" onClick={async()=>{await communityService.reviewGroupMember(id,x.id,false);m.reload()}}>Decline</Button></>:g.data?.my_role==='owner'&&x.id!==g.data.owner_id&&<><select value={x.role} onChange={async e=>{await communityService.setGroupRole(id,x.id,e.target.value);m.reload()}} className="rounded-xl border border-gunmetal bg-graphite p-2 text-xs"><option value="member">Member</option><option value="moderator">Moderator</option><option value="administrator">Administrator</option></select><Button size="sm" variant="ghost" onClick={async()=>{if(confirm(`Transfer ownership to ${x.name}?`)){await communityService.transferGroup(id,x.id);toast('Ownership transferred');g.reload();m.reload()}}}>Transfer</Button></>}</div>)}</Card></section>
    <section><h2 className="mb-3 text-sm font-semibold">Invite members</h2><Card className="divide-y divide-gunmetal">{discover.data?.filter(x=>!m.data?.some(y=>y.id===x.id)).slice(0,8).map(x=><div key={x.id} className="flex items-center gap-3 p-4"><Avatar initials={x.name.split(' ').map(y=>y[0]).slice(0,2).join('')} size={36}/><span className="flex-1 text-sm">{x.name}</span><Button size="sm" variant="outline" onClick={async()=>{await communityService.inviteGroup(id,x.id);toast('Invitation sent')}}>Invite</Button></div>)}</Card></section>
    {g.data?.my_role==='owner'&&<Card className="mt-6 border-red-400/20 p-5"><h2 className="font-medium">Ownership safeguards</h2><p className="mt-2 text-xs leading-relaxed text-silver">Transfer ownership before leaving. Deleting removes the group, feed and group conversation.</p><Button className="mt-4" size="sm" variant="danger" onClick={async()=>{if(confirm(`Delete ${g.data?.name}?`)){await communityService.deleteGroup(id);toast('Group deleted');nav('/groups')}}}>Delete group</Button></Card>}
  </Page></>
}
