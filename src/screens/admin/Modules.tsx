import { useState } from 'react'
import { Boxes, Eye, EyeOff, LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ReasonSheet, Select } from '@/components/ui/FormBits'
import { Card, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { useAsync } from '@/hooks/useAsync'
import { adminService, type ModuleStatus, type PlatformModule } from '@/services/admin'
import { AdminPage } from './Dashboard'

export function AdminModules(){
  const q=useAsync(adminService.modules),[edit,setEdit]=useState<PlatformModule|null>(null),[status,setStatus]=useState<ModuleStatus>('enabled'),[visible,setVisible]=useState(true),toast=useToast()
  const choose=(m:PlatformModule)=>{setEdit(m);setStatus(m.status);setVisible(m.visible)}
  return <AdminPage title="Module registry" subtitle="Control discovery and member writes without deleting records. Maintenance is enforced by database write guards; safety reports, privacy controls and account deletion remain available.">
    {q.loading&&<Skeleton className="h-64 rounded-card"/>}{q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    <div className="grid gap-3 md:grid-cols-2">{q.data?.map(m=><Card key={m.key} className="p-5"><div className="flex items-start gap-3"><div className="grid size-10 place-items-center rounded-xl border border-gunmetal text-gold"><Boxes className="size-4"/></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-medium">{m.name}</h2><span className="rounded-pill border border-gunmetal px-2 py-0.5 text-[0.58rem] uppercase tracking-wider text-silver">{m.status.replace('_',' ')}</span>{!m.implemented&&<span className="rounded-pill border border-gold/30 px-2 py-0.5 text-[0.58rem] uppercase tracking-wider text-gold">Not implemented</span>}</div><p className="mt-2 text-xs leading-relaxed text-silver">{m.description}</p><p className="mt-3 flex items-center gap-1 text-[0.68rem] text-silver">{m.visible?<Eye className="size-3"/>:<EyeOff className="size-3"/>}{m.visible?'Visible in Explore':'Hidden from Explore'}{m.route?` · ${m.route}`:''}</p></div></div><Button className="mt-4" size="sm" variant="outline" onClick={()=>choose(m)}>Change availability</Button></Card>)}</div>
    <ReasonSheet open={!!edit} onClose={()=>setEdit(null)} title={`Update ${edit?.name??'module'}`} description="Existing member data is preserved. Staff retain moderation access. Future modules cannot be enabled until they are implemented." confirm="Confirm module update" onConfirm={async reason=>{if(!edit)return;await adminService.setModule(edit.key,status,visible,reason);toast('Module availability updated');q.reload()}}>
      <Select label="Availability" value={status} onChange={x=>setStatus(x as ModuleStatus)} options={edit?.implemented?['enabled','maintenance','coming_soon']:['maintenance','coming_soon']} labels={{enabled:'Enabled',maintenance:'Maintenance',coming_soon:'Coming soon'}} placeholder="Select availability"/>
      <div className="flex items-center justify-between rounded-2xl border border-gunmetal p-4"><div><p className="text-sm">Visible in Explore</p><p className="mt-1 text-xs text-silver">Hidden modules remain in the registry.</p></div><Toggle checked={visible} onChange={setVisible} label="Visible in Explore"/></div>
      {!edit?.implemented&&<p className="flex gap-2 text-xs leading-relaxed text-silver"><LockKeyhole className="mt-0.5 size-3.5 shrink-0 text-gold"/>This entry is a future placeholder only and cannot be enabled.</p>}
    </ReasonSheet>
  </AdminPage>
}
