import { useState } from 'react'
import { Flag, ShieldCheck } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { ReasonSheet } from '@/components/ui/FormBits'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { relative } from '@/lib/colombo'
import { communityService, type CommunityReport } from '@/services/community'

export function CommunityModeration(){
  const q=useAsync(()=>communityService.reports(),[]),[act,setAct]=useState<{r:CommunityReport;action:'actioned'|'dismissed'}|null>(null)
  return <><PageHeader title="Community reports"/><Page className="py-8"><Card gold className="mb-6 flex gap-3 p-5"><ShieldCheck className="mt-0.5 size-5 text-gold"/><p className="text-xs leading-relaxed text-silver">Reports show only the reported post, comment, group or message and necessary context. They do not grant access to private conversations, group feeds, Matrimony or Kita Roots.</p></Card>
    {q.loading&&<Skeleton className="h-40 rounded-card"/>}{q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    <div className="flex flex-col gap-3">{q.data?.map(r=><Card key={r.id} className="p-5"><div className="flex justify-between gap-3"><p className="text-xs font-semibold uppercase tracking-wider text-gold">{r.type} report</p><span className="text-[0.68rem] text-silver">{relative(r.created_at)}</span></div><p className="mt-3 text-sm">{r.reason}</p><blockquote className="mt-3 rounded-2xl border border-gunmetal bg-graphite p-4 text-xs leading-relaxed text-silver">{String(r.snapshot.body??r.snapshot.name??'Reported media')}</blockquote><div className="mt-4 flex gap-2"><Button size="sm" onClick={()=>setAct({r,action:'actioned'})}>Action taken</Button><Button size="sm" variant="ghost" onClick={()=>setAct({r,action:'dismissed'})}>Dismiss</Button></div></Card>)}</div>
    {!q.loading&&!q.data?.length&&<EmptyState icon={<Flag className="size-5"/>} title="No open community reports" body="New reports will appear here with only the context needed to review them."/>}
    <ReasonSheet open={!!act} onClose={()=>setAct(null)} title={act?.action==='actioned'?'Record action':'Dismiss report'} confirm="Save decision" onConfirm={async note=>{if(act)await communityService.resolveReport(act.r.id,act.action,note);q.reload()}}/>
  </Page></>
}
