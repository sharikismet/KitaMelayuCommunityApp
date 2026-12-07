import { useState } from 'react'
import { storageWarning } from '@/lib/storageBudget'
import { Navigate } from 'react-router'
import { useApp } from '@/app/AppContext'
import { isAdmin } from '@/lib/roles'
import { useAsync } from '@/hooks/useAsync'
import { adminService, type StorageCategory } from '@/services/admin'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { AdminPage } from './Dashboard'

const labels:Record<string,[string,string]>={
  avatars:['Profile photographs','Per member'],
  'matrimony-photos':['Matrimony photographs','Per matrimonial profile'],
  'community-media':['Community media','Per uploading member'],
  'genealogy-archive':['Family tree archives','Per family tree'],
  'services-media':['Service listing media','Per uploading member'],
  'community-media:events':['Event media','Per event'],
  'community-media:associations':['Organisation media','Per organisation'],
  'janazah-photos':['Janazah photographs','Per submitting member'],
  'member-documents':['Member documents','No additional object quota'],
  'matrimony-verification':['Identity documents','Uploads disabled'],
}
function bytes(n:number){
  if(n<1024)return n.toLocaleString()+' B'
  const units=['KiB','MiB','GiB','TiB'];let v=n/1024,i=0
  while(v>=1024&&i<units.length-1){v/=1024;i++}
  return v.toLocaleString(undefined,{maximumFractionDigits:2})+' '+units[i]
}
export function AdminStorage(){
  const {session}=useApp()
  if(!isAdmin(session?.user?.roles))return <Navigate to="/admin" replace/>
  return <StoragePanel/>
}
function StoragePanel(){
  const q=useAsync(adminService.storage),d=q.data
  return <AdminPage title="Storage management" subtitle="Aggregate file counts and known object sizes across Kita Melayu. No private files, paths or member identifiers are displayed.">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-silver">{d?'Snapshot: '+new Date(d.measured_at).toLocaleString():'No snapshot yet'}</p><Button size="sm" variant="outline" disabled={q.loading} onClick={q.reload}>Refresh usage</Button></div>
    {q.loading&&!d&&<Skeleton className="h-64 rounded-card"/>}
    {q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    {d&&<>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Stored objects" value={d.objects.toLocaleString()}/>
        <Metric label="Known file sizes" value={bytes(d.known_bytes)} detail={d.unknown_sizes?d.unknown_sizes+' objects have unknown size':'All listed object sizes known'}/>
        <Metric label="Pending cleanup records" value={String(d.pending_cleanup)}/>
        <Metric label="Retry limit reached" value={String(d.retry_limit_reached)}/>
      </div>
      <Card className="p-5">
        <h2 className="text-sm font-medium">Free-tier storage planning</h2>
        <p className="mt-2 text-sm text-gold">{storageWarning(d.known_bytes).percent.toFixed(1)}% of 1 GB planning budget (known sizes only)</p>
        <progress aria-label="Known size against planning budget" className="mt-3 h-2 w-full accent-[var(--km-gold)]" max={100} value={Math.min(100,storageWarning(d.known_bytes).percent)}/>
        <p className="mt-2 text-xs text-silver">Status: {storageWarning(d.known_bytes).level}. Warnings at 60%, 75%, 90% and 95%. At 95%, review whether to temporarily restrict uploads. No automatic restriction, paid upgrade or deletion.</p>
        <p className="mt-2 text-xs text-silver">This project's managed objects only; other projects and unknown sizes are excluded. Check the Supabase organisation usage dashboard for actual shared storage and bandwidth.</p>
      </Card>
      <Card className="p-4 text-xs leading-relaxed text-silver">These are Storage metadata estimates for managed buckets, not Supabase billing, egress or plan capacity. Missing sizes are excluded, not assumed zero. Retired paths: {d.retired_paths}. Automatic destructive cleanup remains disabled until staging approval. Quota changes never delete existing files.</Card>
      <div className="grid gap-3 xl:grid-cols-2">{d.categories.map(c=><Category key={c.key+':'+c.max_objects} c={c} reload={q.reload} disabled={q.loading||!!q.error}/>)}</div>
    </>}
  </AdminPage>
}
function Metric({label,value,detail}:{label:string;value:string;detail?:string}){
  return <Card className="min-w-0 p-4"><p className="text-xs text-silver">{label}</p><p className="mt-2 break-words text-xl font-semibold">{value}</p>{detail&&<p className="mt-1 text-xs text-silver">{detail}</p>}</Card>
}
function Category({c,reload,disabled}:{c:StorageCategory;reload:()=>void;disabled:boolean}){
  const [editing,setEditing]=useState(false),[limit,setLimit]=useState(String(c.max_objects??'')),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const toast=useToast()
  const [label,scope]=labels[c.key]??[c.key,'Managed bucket']
  const editable=c.max_objects!==null&&!['member-documents','matrimony-verification'].includes(c.key)
  const valid=/^\d+$/.test(limit)&&Number(limit)>=1&&Number(limit)<=(c.key==='matrimony-photos'?6:100000)&&reason.trim().length>=5&&reason.trim().length<=1000
  const save=async()=>{
    if(!valid||busy||disabled)return
    if(!window.confirm('Change this upload allowance from '+c.max_objects+' to '+limit+' files? Existing files will not be deleted.'))return
    setBusy(true);setError('')
    try{await adminService.setStorageQuota(c.key,Number(limit),c.max_objects,reason.trim());toast('Storage quota updated');setEditing(false);setReason('');reload()}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <Card className="p-5">
    <div className="flex items-start justify-between gap-3"><div><h2 className="font-medium">{label}</h2><p className="mt-1 text-xs text-silver">{scope}</p></div><p className="shrink-0 text-sm text-gold">{c.max_objects===null?'Not set':c.max_objects+' files'}</p></div>
    <p className="mt-4 text-sm">{c.objects.toLocaleString()} objects · {bytes(c.known_bytes)} known</p>
    {c.unknown_sizes>0&&<p className="mt-1 text-xs text-silver">{c.unknown_sizes} missing size metadata</p>}
    {c.at_or_above_limit>0&&<p className="mt-2 text-xs text-amber-300 light:text-amber-800">{c.at_or_above_limit} namespaces at or above limit ({c.above_limit} over)</p>}
    {editable&&!editing&&<Button size="sm" variant="outline" disabled={disabled} className="mt-4" onClick={()=>setEditing(true)}>Edit limit</Button>}
    {editing&&<div className="mt-4 flex flex-col gap-3"><Field label="Maximum files" type="number" min={1} max={c.key==='matrimony-photos'?6:100000} value={limit} onChange={e=>setLimit(e.target.value)} disabled={busy||disabled}/><TextArea label="Reason for change" value={reason} onChange={v=>setReason(v.slice(0,1000))} rows={2}/>{error&&<p role="alert" className="text-sm text-red-300">{error}</p>}<div className="flex flex-wrap gap-2"><Button size="sm" loading={busy} disabled={!valid||disabled||Number(limit)===c.max_objects} onClick={()=>void save()}>Save limit</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>{setEditing(false);setLimit(String(c.max_objects));setReason('');setError('')}}>Cancel</Button></div></div>}
  </Card>
}
