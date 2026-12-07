import { useEffect, useState } from 'react'
import { BellRing, CalendarClock, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Check, ReasonSheet, Select } from '@/components/ui/FormBits'
import { Sheet } from '@/components/ui/Sheet'
import { Card, Chip, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { useAsync } from '@/hooks/useAsync'
import { relative, formatDate, formatTime } from '@/lib/colombo'
import { announcementScheduleInput, announcementScheduleIso, announcementFormError } from '@/lib/announcementForm'
import { adminService, type Announcement } from '@/services/admin'
import { AdminPage } from './Dashboard'

const blank={title:'',body:'',kind:'notice',audience:'members',publish_at:'',persistent:false}
export function AdminAnnouncements(){
  const [tab,setTab]=useState('all'),[edit,setEdit]=useState<Announcement|null|false>(false),[action,setAction]=useState<{a:Announcement;publish:boolean}|null>(null),q=useAsync(()=>adminService.announcements(tab),[tab]),toast=useToast()
  return <AdminPage title="Platform announcements" subtitle="Create real member notices, maintenance messages and important updates. Optional persistent delivery uses the existing notification inbox; native push is not available.">
    <div className="flex flex-wrap gap-2">{['all','draft','scheduled','published','withdrawn'].map(x=><Chip key={x} active={tab===x} onClick={()=>setTab(x)}>{x}</Chip>)}<Button className="ml-auto" size="sm" icon={<Plus className="size-4"/>} onClick={()=>setEdit(null)}>New announcement</Button></div>
    {q.loading&&<Skeleton className="h-40 rounded-card"/>}{q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    <div className="grid gap-3 md:grid-cols-2">{q.data?.map(a=><Card key={a.id} className="p-5"><div className="flex items-center justify-between gap-3"><span className="rounded-pill border border-gold/30 px-2.5 py-1 text-[0.6rem] uppercase tracking-wider text-gold">{a.status}</span><span className="text-[0.65rem] text-silver">{relative(a.created_at)}</span></div><h2 className="mt-4 font-medium">{a.title}</h2><p className="mt-2 line-clamp-4 text-xs leading-relaxed text-silver">{a.body}</p><p className="mt-3 text-[0.68rem] text-silver">{a.audience} · {a.kind}{a.publish_at?` · scheduled ${formatDate(a.publish_at,'short')+' '+formatTime(a.publish_at)+' (Sri Lanka time)'}`:''}{a.persistent_notification?' · persistent notification':''}</p><div className="mt-4 flex gap-2">{a.status!=='published'&&<Button size="sm" variant="outline" icon={<Pencil className="size-3.5"/>} onClick={()=>setEdit(a)}>Edit</Button>}{a.status!=='published'?<Button size="sm" onClick={()=>setAction({a,publish:true})}>Publish now</Button>:<Button size="sm" variant="danger" onClick={()=>setAction({a,publish:false})}>Withdraw</Button>}</div></Card>)}</div>
    {!q.loading&&!q.data?.length&&<EmptyState icon={<BellRing className="size-5"/>} title="No announcements in this view"/>}
    <AnnouncementEditor value={edit} onClose={()=>setEdit(false)} onSaved={()=>{setEdit(false);q.reload()}}/>
    <ReasonSheet open={!!action} onClose={()=>setAction(null)} title={action?.publish?'Publish announcement':'Withdraw announcement'} description={action?.publish?'Publishing makes this visible immediately. If persistent delivery is selected, each intended member receives an in-app notification.':'The announcement stops appearing, but already delivered notifications remain in member inboxes.'} confirm={action?.publish?'Publish':'Withdraw'} tone={action?.publish?'primary':'danger'} onConfirm={async reason=>{if(action)await adminService.publishAnnouncement(action.a.id,action.publish,reason);toast('Announcement updated');q.reload()}}/>
  </AdminPage>
}
function AnnouncementEditor({value,onClose,onSaved}:{value:Announcement|null|false;onClose:()=>void;onSaved:()=>void}){
  const [f,setF]=useState(blank),[busy,setBusy]=useState(false),[error,setError]=useState(''),toast=useToast()
  const open=value!==false
  useEffect(()=>{if(open){setF(value?{title:value.title,body:value.body,kind:value.kind,audience:value.audience,publish_at:announcementScheduleInput(value.publish_at),persistent:value.persistent_notification}:blank);setError('')}},[open,value])
  const validation=announcementFormError(f.title,f.body,f.publish_at)
  const save=async()=>{
    if(busy)return
    if(validation){setError(validation);return}
    setBusy(true);setError('')
    try{
      await adminService.saveAnnouncement(value?value.id:null,{title:f.title.trim(),body:f.body.trim(),kind:f.kind,audience:f.audience,publish_at:announcementScheduleIso(f.publish_at),persistent_notification:f.persistent})
      toast('Announcement saved');onSaved()
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <Sheet open={open} onClose={()=>{if(!busy)onClose()}} title={value?'Edit announcement':'New announcement'}>
    <form className="flex flex-col gap-5" onSubmit={e=>{e.preventDefault();void save()}}>
      <Field label="Title" required maxLength={140} value={f.title} onChange={e=>setF({...f,title:e.target.value})} hint="Required · 3–140 characters"/>
      <TextArea label="Message" value={f.body} onChange={body=>setF({...f,body})} rows={6}/>
      <p className="-mt-4 text-xs text-silver">Required · 3–4,000 characters</p>
      <Select label="Type" value={f.kind} onChange={kind=>setF({...f,kind})} options={['notice','maintenance','important']} placeholder="Choose type"/>
      <Select label="Audience" value={f.audience} onChange={audience=>setF({...f,audience})} options={['members','staff']} placeholder="Choose audience"/>
      <Field label="Schedule (optional, Sri Lanka time)" type="datetime-local" value={f.publish_at} onChange={e=>setF({...f,publish_at:e.target.value})}/>
      <Check checked={f.persistent} onChange={persistent=>setF({...f,persistent})}>Create an in-app notification when published.</Check>
      <p className="text-xs leading-relaxed text-silver"><CalendarClock className="mr-1 inline size-3.5 text-gold"/>Scheduled announcements become visible when due. Persistent delivery requires the verified server scheduler or an administrator running due publications.</p>
      {error&&<p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
      <Button type="submit" loading={busy}>Save announcement</Button>
    </form>
  </Sheet>
}
