import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, ClipboardCheck, LockKeyhole, ShieldAlert } from 'lucide-react'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { adminService } from '@/services/admin'
import { AdminPage } from './Dashboard'

export function AdminModeration({approvalsOnly=false}:{approvalsOnly?:boolean}){
  const [module,setModule]=useState('all'),[range,setRange]=useState('all')
  const from=range==='all'?undefined:new Date(Date.now()-Number(range)*86400000).toISOString()
  const q=useAsync(()=>adminService.moderation(from),[range])
  const rows=(q.data??[]).filter(x=>(module==='all'||x.module===module)&&(!approvalsOnly||['janazah','organisations','matrimony'].includes(x.module)))
  return <AdminPage title={approvalsOnly?'Pending approvals & verifications':'Central moderation inbox'} subtitle="This centre aggregates real queue counts and routes authorised staff to the existing specialist workflows. It never expands access to private trees, conversations, questionnaires, photographs or documents.">
    <div className="flex flex-wrap gap-2"><Chip active={module==='all'} onClick={()=>setModule('all')}>All modules</Chip>{['janazah','organisations','events','matrimony','roots','community'].map(x=><Chip key={x} active={module===x} onClick={()=>setModule(x)}>{x}</Chip>)}<select value={range} onChange={e=>setRange(e.target.value)} className="ml-auto h-9 rounded-pill border border-gunmetal bg-graphite px-4 text-xs"><option value="all">All dates</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select></div>
    {q.loading&&<div className="grid gap-3 md:grid-cols-2">{[1,2,3].map(x=><Skeleton key={x} className="h-32 rounded-card"/>)}</div>}{q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{rows.map(x=><Card key={x.module} className="p-5"><div className="flex items-start gap-3"><div className="grid size-10 place-items-center rounded-xl border border-gunmetal text-gold">{x.allowed?<ClipboardCheck className="size-4"/>:<LockKeyhole className="size-4"/>}</div><div className="min-w-0 flex-1"><p className="text-sm font-medium">{x.label}</p><p className="mt-1 text-2xl font-semibold">{x.count}</p></div></div>{x.note&&<p className="mt-3 text-xs leading-relaxed text-silver">{x.note}</p>}{x.allowed&&x.route?<Link to={x.route} className="mt-4 inline-flex items-center gap-1 text-xs text-gold">Open existing review screen <ArrowUpRight className="size-3"/></Link>:<p className="mt-4 text-[0.68rem] text-silver">{x.allowed?'No safe in-app action is currently available.':'Your platform role does not authorise this queue.'}</p>}</Card>)}</div>
    {!q.loading&&!rows.length&&<EmptyState icon={<ShieldAlert className="size-5"/>} title="No matching queues"/>}
    <Card gold className="p-5"><p className="text-sm font-medium">Governance boundary</p><p className="mt-2 text-xs leading-relaxed text-silver">Organisation events remain owner-managed and do not require routine platform approval. Administrators can use existing organisation verification and safety actions without taking over organisation membership or roles.</p></Card>
  </AdminPage>
}
