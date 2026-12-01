import { useEffect, useState } from 'react'
import { CheckCircle2, ChevronRight, Search, Shield, ShieldAlert } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Button } from '@/components/ui/Button'
import { ReasonSheet } from '@/components/ui/FormBits'
import { Sheet } from '@/components/ui/Sheet'
import { Avatar, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { useAsync } from '@/hooks/useAsync'
import { relative } from '@/lib/colombo'
import { isAdmin, PLATFORM_ROLE_LABEL } from '@/lib/roles'
import { adminService, type AdminMember, type MemberDetail } from '@/services/admin'
import type { Role } from '@/services/auth'
import { AdminPage } from './Dashboard'

export function AdminMembers({rolesOnly=false}:{rolesOnly?:boolean}){
  const {session}=useApp()
  if(!isAdmin(session?.user?.roles))return <AdminPage title={rolesOnly?'Roles & permissions':'Member management'}><EmptyState icon={<ShieldAlert className="size-5"/>} title="Administrators only" body="Member records and platform roles require administrator authority."/></AdminPage>
  return <AdminMembersInner rolesOnly={rolesOnly}/>
}
function AdminMembersInner({rolesOnly}:{rolesOnly:boolean}){
  const [query,setQuery]=useState(''),[status,setStatus]=useState('all'),[role,setRole]=useState('all'),[version,setVersion]=useState(0),[rows,setRows]=useState<AdminMember[]>([]),[more,setMore]=useState(false),[selected,setSelected]=useState<string|null>(null)
  const q=useAsync(()=>adminService.members(query,status,role),[query,status,role,version])
  useEffect(()=>{if(q.data)setRows(q.data)},[q.data])
  return <AdminPage title={rolesOnly?'Roles & permissions':'Member management'} subtitle={rolesOnly?'Platform roles are separate from organisation, group and genealogy permissions. Every change requires confirmation, a reason and an audit record.':'Search account metadata, review status and documented administrative history. Passwords, tokens, private messages and restricted module data are never available.'}>
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_12rem_12rem]"><label className="flex h-11 items-center gap-3 rounded-xl border border-gunmetal bg-carbon px-4"><Search className="size-4 text-silver"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search name or email" className="w-full bg-transparent text-sm outline-none"/></label><select value={status} onChange={e=>setStatus(e.target.value)} className="rounded-xl border border-gunmetal bg-graphite px-3 text-xs"><option value="all">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="restricted">Restricted</option></select><select value={role} onChange={e=>setRole(e.target.value)} className="rounded-xl border border-gunmetal bg-graphite px-3 text-xs"><option value="all">All roles</option><option value="member">Members</option><option value="verified_rep">Verified representatives</option><option value="moderator">Moderators</option><option value="admin">Administrators</option></select></div>
    {q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    <Card className="divide-y divide-gunmetal overflow-x-auto">{q.loading&&!q.data&&[1,2,3].map(x=><Skeleton key={x} className="m-4 h-16"/>)}{rows.map(m=><button key={m.id} onClick={()=>setSelected(m.id)} className="flex min-w-[42rem] w-full items-center gap-4 p-4 text-left hover:bg-pearl/[0.02]"><Avatar initials={m.name.split(' ').map(x=>x[0]).slice(0,2).join('')} size={42}/><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{m.name}</p><p className="truncate text-xs text-silver">{m.email} · joined {relative(m.created_at)}</p></div><span className={`rounded-pill border px-3 py-1 text-[0.65rem] ${m.status==='active'?'border-gunmetal text-silver':'border-amber-400/30 text-gold'}`}>{m.status}</span><div className="w-44 truncate text-xs text-silver">{m.roles.map(r=>PLATFORM_ROLE_LABEL[r]).join(' · ')}</div>{m.email_confirmed?<CheckCircle2 className="size-4 text-gold"/>:<span className="text-[0.65rem] text-silver">Unconfirmed</span>}<ChevronRight className="size-4 text-silver"/></button>)}{!q.loading&&!rows.length&&<EmptyState title="No members found"/>}</Card>
    {rows.length>=30&&<Button variant="ghost" loading={more} onClick={async()=>{setMore(true);const page=await adminService.members(query,status,role,rows.at(-1)?.created_at);setRows(v=>[...v,...page]);setMore(false)}}>Load more members</Button>}
    <MemberSheet id={selected} onClose={()=>setSelected(null)} onChanged={()=>setVersion(v=>v+1)} rolesOnly={rolesOnly}/>
  </AdminPage>
}

type Action={kind:'role';role:Role;enable:boolean}|{kind:'account';action:'suspend'|'restrict'|'reinstate'}
function MemberSheet({id,onClose,onChanged,rolesOnly}:{id:string|null;onClose:()=>void;onChanged:()=>void;rolesOnly:boolean}){
  const q=useAsync(()=>id?adminService.member(id):Promise.resolve(null),[id]),[action,setAction]=useState<Action|null>(null),toast=useToast()
  const d=q.data as MemberDetail|null
  const done=()=>{q.reload();onChanged();setAction(null)}
  return <Sheet open={!!id} onClose={onClose} title={rolesOnly?'Platform permissions':'Member account'}><div className="flex flex-col gap-5">{q.loading&&<Skeleton className="h-52"/>}{q.error&&<ErrorState message={q.error.message}/>}
    {d&&<><div className="flex items-center gap-4"><Avatar initials={d.name.split(' ').map(x=>x[0]).slice(0,2).join('')} size={56} gold/><div><h2 className="font-medium">{d.name}</h2><p className="text-xs text-silver">{d.email} · {d.email_confirmed?'Email confirmed':'Email not confirmed'}</p><p className="mt-1 text-xs text-gold">{d.status}</p></div></div>
      <section><h3 className="text-[0.65rem] font-semibold uppercase tracking-wider text-silver">Platform roles</h3><div className="mt-3 flex flex-col gap-2">{(['verified_rep','moderator','admin'] as Role[]).map(r=>{const has=d.roles.includes(r);return <div key={r} className="flex items-center gap-3 rounded-2xl border border-gunmetal p-3"><Shield className="size-4 text-gold"/><span className="flex-1 text-sm">{PLATFORM_ROLE_LABEL[r]}</span><Button size="sm" variant={has?'danger':'outline'} onClick={()=>setAction({kind:'role',role:r,enable:!has})}>{has?'Revoke':'Grant'}</Button></div>})}</div><p className="mt-2 text-[0.68rem] text-silver">The base Member role remains. Group and organisation roles never grant these permissions.</p></section>
      {!rolesOnly&&<><section><h3 className="text-[0.65rem] font-semibold uppercase tracking-wider text-silver">Account access</h3><div className="mt-3 flex gap-2">{d.status==='active'?<><Button size="sm" variant="danger" onClick={()=>setAction({kind:'account',action:'suspend'})}>Suspend</Button><Button size="sm" variant="outline" onClick={()=>setAction({kind:'account',action:'restrict'})}>Restrict</Button></>:<Button size="sm" onClick={()=>setAction({kind:'account',action:'reinstate'})}>Reinstate</Button>}</div><p className="mt-2 text-xs leading-relaxed text-silver">Restrictions block module writes server-side but preserve recovery, privacy controls, safety reporting and account deletion.</p></section>
      <section><h3 className="text-[0.65rem] font-semibold uppercase tracking-wider text-silver">Administrative history</h3><div className="mt-3 flex flex-col gap-2">{d.history.map((h,i)=><div key={`${h.at}-${i}`} className="rounded-xl border border-gunmetal p-3"><p className="text-xs">{h.action.replace(/[._]/g,' ')}</p><p className="mt-1 text-[0.65rem] text-silver">{relative(h.at)}</p></div>)}{!d.history.length&&<p className="text-xs text-silver">No administrative actions recorded.</p>}</div></section></>}
    </>}
    <ReasonSheet open={!!action} onClose={()=>setAction(null)} title={action?.kind==='role'?`${action.enable?'Grant':'Revoke'} ${PLATFORM_ROLE_LABEL[action.role]}`:`${action?.action} account`} description="Confirm the member, action and reason carefully. This is recorded permanently in the audit history." confirm="Confirm action" tone={action?.kind==='account'&&action.action!=='reinstate'?'danger':'primary'} onConfirm={async reason=>{if(!id||!action)return;if(!confirm('Confirm this administrative action?'))throw new Error('Action cancelled');if(action.kind==='role')await adminService.setRole(id,action.role,action.enable,reason);else await adminService.restrict(id,action.action,reason);toast('Administrative action recorded');done()}}/>
  </div></Sheet>
}
