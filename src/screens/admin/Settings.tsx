import { useState } from 'react'
import { ExternalLink, KeyRound, LockKeyhole, Save } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/Field'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { useAsync } from '@/hooks/useAsync'
import { relative } from '@/lib/colombo'
import { adminService, type PlatformSetting } from '@/services/admin'
import { AdminPage } from './Dashboard'

export function AdminSettings(){
  const q=useAsync(adminService.settings)
  return <AdminPage title="Platform settings" subtitle="Only an explicit allowlist of non-secret operational messages can be edited here. Authentication, API credentials, storage, email and database settings stay in the Supabase Dashboard.">
    {q.loading&&<Skeleton className="h-64 rounded-card"/>}{q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    <div className="grid gap-3">{q.data?.map(s=><SettingRow key={s.key} setting={s} onSaved={q.reload}/>)}</div>
    <Card gold className="p-5"><div className="flex gap-3"><KeyRound className="mt-0.5 size-5 shrink-0 text-gold"/><div><h2 className="text-sm font-medium">Supabase-managed configuration</h2><p className="mt-2 text-xs leading-relaxed text-silver">Secrets, credentials, authentication providers, SMTP, storage policies, database extensions, backups and realtime publication cannot be viewed or changed here. Use the connected Supabase Dashboard with an appropriately authorised operator.</p><p className="mt-3 inline-flex items-center gap-1 text-xs text-gold">External operator action required <ExternalLink className="size-3"/></p></div></div></Card>
    <Card className="p-5"><div className="flex gap-3"><LockKeyhole className="mt-0.5 size-5 shrink-0 text-gold"/><div><h2 className="text-sm font-medium">Identity-document uploads disabled</h2><p className="mt-2 text-xs leading-relaxed text-silver">Matrimony identity-document uploads remain forcibly disabled until reliable server-side deletion infrastructure is deployed.</p></div></div></Card>
  </AdminPage>
}
function SettingRow({setting,onSaved}:{setting:PlatformSetting;onSaved:()=>void}){
  const [value,setValue]=useState(setting.value??''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),toast=useToast(),readOnly=setting.key==='app_version'
  return <Card className="p-5"><div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-medium">{setting.key.replace(/_/g,' ')}</h2><p className="mt-1 text-xs text-silver">{setting.description}</p></div>{readOnly&&<span className="rounded-pill border border-gunmetal px-2 py-1 text-[0.58rem] uppercase tracking-wider text-silver">Read only</span>}</div>{readOnly?<p className="mt-4 font-mono text-sm text-gold">{String(value)}</p>:<div className="mt-4 grid gap-4 md:grid-cols-2"><TextArea label="Value" value={String(value)} onChange={setValue} rows={3}/><TextArea label="Reason for change" value={reason} onChange={setReason} rows={3}/><Button className="md:col-span-2 md:justify-self-start" size="sm" icon={<Save className="size-3.5"/>} loading={busy} onClick={async()=>{setBusy(true);try{await adminService.setSetting(setting.key,String(value),reason);toast('Setting updated');setReason('');onSaved()}catch(e){toast((e as Error).message)}finally{setBusy(false)}}}>Save setting</Button></div>}<p className="mt-3 text-[0.65rem] text-silver">Last changed {relative(setting.updated_at)}</p></Card>
}
