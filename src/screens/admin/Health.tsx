import { Link } from 'react-router'
import { Activity, AlertTriangle, CheckCircle2, Clock3, HardDrive } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { useAsync } from '@/hooks/useAsync'
import { adminService } from '@/services/admin'
import { AdminPage } from './Dashboard'

export function AdminHealth(){
  const q=useAsync(adminService.health),toast=useToast(),h=q.data
  const run=async()=>{try{const n=await adminService.publishDue();toast(`${n} scheduled announcement${n===1?'':'s'} published`);q.reload()}catch(e){toast((e as Error).message)}}
  return <AdminPage title="System health" subtitle="Browser-safe diagnostics only. This page does not claim access to service-role operations, infrastructure secrets or pg_cron internals.">
    {q.loading&&<Skeleton className="h-64 rounded-card"/>}{q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    {h&&<><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Database" value={h.database} good={h.database==='available'}/><Metric label="Active restrictions" value={String(h.restrictions_active)} good/><Metric label="Announcements due" value={String(h.announcements_due)} good={!h.announcements_due}/><Metric label="Identity uploads" value={h.matrimony_document_uploads?'enabled':'disabled'} good={!h.matrimony_document_uploads}/></div>
      <Card className="p-5"><h2 className="flex items-center gap-2 text-sm font-medium"><HardDrive className="size-4 text-gold"/>Media cleanup retry queues</h2><div className="mt-4 grid gap-3 sm:grid-cols-3">{Object.entries(h.cleanup).map(([k,v])=><div key={k} className="rounded-2xl border border-gunmetal p-4"><p className="text-xs capitalize text-silver">{k.replace(/_/g,' ')}</p><p className="mt-1 text-2xl font-semibold">{v}</p></div>)}</div><p className="mt-4 text-xs leading-relaxed text-silver">Pending cleanup records and retry-limit counts. Worker deployment and scheduling must be verified separately; use specialist module screens for authorised cleanup flows.</p><div className="mt-3 flex flex-wrap gap-3 text-xs text-gold"><Link to="/matches/moderation">Matrimony moderation</Link><Link to="/roots/moderation">Roots moderation</Link><Link to="/community/moderation">Community moderation</Link></div></Card>
      <Card gold className="p-5"><h2 className="flex items-center gap-2 text-sm font-medium"><Clock3 className="size-4 text-gold"/>Scheduled announcements</h2><p className="mt-2 text-xs leading-relaxed text-silver">{h.scheduled_jobs}</p>{h.scheduled_last_run?<p className="mt-2 text-xs text-silver">Last successful server run: {new Date(h.scheduled_last_run.at).toLocaleString('en-LK',{timeZone:'Asia/Colombo'})} (Sri Lanka time). Published {h.scheduled_last_run.announcements} announcements; sent {h.scheduled_last_run.reminders} reminders.</p>:<p className="mt-2 text-xs text-silver">No successful run recorded by the new server entry point.</p>}<Button className="mt-4" size="sm" onClick={run}>Publish due announcements now ({h.announcements_due})</Button></Card>
      <div className="grid gap-3 md:grid-cols-3"><Status label="Realtime" value={h.realtime}/><Status label="Native push" value={h.native_push}/><Status label="Server media worker" value={h.server_media_worker}/></div>
    </>}
  </AdminPage>
}
function Metric({label,value,good}:{label:string;value:string;good:boolean}){return <Card className="p-5"><p className="text-xs text-silver">{label}</p><p className="mt-2 flex items-center gap-2 text-lg font-semibold">{good?<CheckCircle2 className="size-4 text-gold"/>:<AlertTriangle className="size-4 text-amber-300"/>}{value}</p></Card>}
function Status({label,value}:{label:string;value:string}){return <Card className="p-5"><Activity className="size-4 text-gold"/><p className="mt-3 text-sm font-medium">{label}</p><p className="mt-2 text-xs leading-relaxed text-silver">{value}</p></Card>}
