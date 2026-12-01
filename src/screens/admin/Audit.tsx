import { useEffect, useState } from 'react'
import { FileClock, Search } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { relative } from '@/lib/colombo'
import { adminService, type AuditRow } from '@/services/admin'
import { AdminPage } from './Dashboard'

export function AdminAudit(){
  const [query,setQuery]=useState(''),[action,setAction]=useState(''),[rows,setRows]=useState<AuditRow[]>([]),[more,setMore]=useState(false),q=useAsync(()=>adminService.audit(query,action),[query,action])
  useEffect(()=>{setRows([])},[query,action])
  const shown=rows.length?rows:(q.data??[])
  return <AdminPage title="Immutable audit history" subtitle="Search administrative actions and their documented metadata. Audit records cannot be updated or deleted by application users.">
    <div className="grid gap-3 md:grid-cols-[1fr_14rem]"><label className="flex h-11 items-center gap-3 rounded-xl border border-gunmetal bg-carbon px-4"><Search className="size-4 text-silver"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search actor, target, reason or action" className="w-full bg-transparent text-sm outline-none"/></label><input value={action} onChange={e=>setAction(e.target.value)} placeholder="Action prefix" className="h-11 rounded-xl border border-gunmetal bg-carbon px-4 text-sm outline-none"/></div>
    {q.loading&&!q.data&&<Skeleton className="h-64 rounded-card"/>}{q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    <Card className="divide-y divide-gunmetal">{shown.map(r=><div key={r.id} className="p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">{r.action.replace(/[._]/g,' ')}</p><span className="text-[0.65rem] text-silver">{relative(r.created_at)}</span></div><p className="mt-1 text-xs text-silver">{r.actor??r.actor_id??'System'}{r.target?` · target ${r.target}`:''}</p>{r.meta&&<pre className="mt-3 overflow-x-auto rounded-xl bg-obsidian p-3 text-[0.65rem] leading-relaxed text-silver">{JSON.stringify(r.meta,null,2)}</pre>}</div>)}{!q.loading&&!shown.length&&<EmptyState icon={<FileClock className="size-5"/>} title="No matching audit records"/>}</Card>
    {shown.length>=50&&<Button variant="ghost" loading={more} onClick={async()=>{setMore(true);const next=await adminService.audit(query,action,shown.at(-1)?.created_at);setRows([...shown,...next]);setMore(false)}}>Load older records</Button>}
  </AdminPage>
}
