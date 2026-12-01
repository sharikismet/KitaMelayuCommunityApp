import { useState } from 'react'
import { Link } from 'react-router'
import { AlertCircle, ArrowUpRight, ShieldAlert } from 'lucide-react'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { adminService } from '@/services/admin'
import { communityServices } from '@/services/communityServices'

const label:Record<string,string>={members:'Members',verified_accounts:'Email verified',registrations:'New registrations',organisations:'Organisations',events:'Events',janazah:'Janazah notices',matrimony:'Matrimony applications',family_trees:'Family trees',community_groups:'Community groups',posts:'Community posts'}
const pendingLabel:Record<string,string>={janazah:'Janazah submissions',janazah_corrections:'Janazah corrections',organisations:'Organisation verification',event_reports:'Event safety reports',matrimony_applications:'Matrimony applications',matrimony_verifications:'Identity / adult verification',matrimony_reports:'Matrimony reports',roots_reports:'Kita Roots reports',roots_privacy:'Roots privacy requests',community_reports:'Community reports'}
const date=(d:Date)=>d.toISOString().slice(0,10)
export function AdminDashboard(){
  const [range,setRange]=useState('30')
  const days=Number(range),to=date(new Date()),from=date(new Date(Date.now()-(days-1)*86400000))
  const q=useAsync(()=>adminService.overview(from,to),[range]),services=useAsync(communityServices.stats)
  const d=q.data,max=Math.max(1,...(d?.growth.map(x=>x.registrations)??[1])),pending=d?Object.values(d.pending).reduce((a,b)=>a+b,0):0
  return <AdminPage title="Dashboard overview" subtitle="Real aggregate platform statistics. Private records and message content are never included.">
    <div className="flex justify-end"><select value={range} onChange={e=>setRange(e.target.value)} className="h-10 rounded-xl border border-gunmetal bg-graphite px-3 text-xs"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last year</option></select></div>
    {services.data&&<Card className="p-5"><p className="text-[0.62rem] font-semibold uppercase tracking-wider text-gold">Additional community services</p><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">{Object.entries(services.data.approved).map(([k,v])=><div key={k}><p className="text-xl font-semibold">{v}</p><p className="mt-1 text-[0.65rem] capitalize text-silver">{k}</p></div>)}</div><p className="mt-4 text-xs text-silver">{services.data.pending} pending · {services.data.open_reports} open reports · {services.data.pending_claims} ownership claims</p></Card>}
    {q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    {q.loading&&<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[1,2,3,4,5].map(x=><Skeleton key={x} className="h-28 rounded-card"/>)}</div>}
    {d&&<><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{Object.entries(d.stats).map(([k,v])=><Card key={k} className="p-5"><p className="text-[0.62rem] uppercase tracking-[0.16em] text-silver">{label[k]??k}</p><p className="mt-3 font-display text-2xl font-semibold">{v.toLocaleString()}</p>{k==='registrations'&&<p className="mt-1 text-[0.68rem] text-gold">{days}-day range</p>}</Card>)}</div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(20rem,1fr)]"><Card className="p-5"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Registration growth</h2><span className="text-[0.68rem] text-silver">{from} — {to}</span></div><div className="mt-6 flex h-44 items-end gap-1" aria-label="Registration growth chart">{d.growth.map((x,i)=><div key={x.date} title={`${x.date}: ${x.registrations}`} className="group flex min-w-0 flex-1 flex-col justify-end"><span className="mx-auto hidden text-[0.55rem] text-gold group-hover:block">{x.registrations}</span><span className="min-h-0.5 rounded-t-sm bg-gradient-to-t from-gold/40 to-gold" style={{height:`${Math.max(2,x.registrations/max*100)}%`}}/></div>)}</div><p className="mt-3 text-xs text-silver">Daily registrations from real profile creation dates.</p></Card>
      <Card className="p-5"><div className="flex items-center gap-2"><ShieldAlert className="size-4 text-gold"/><h2 className="text-sm font-semibold">Pending actions</h2><span className="ml-auto rounded-pill bg-gold px-2 py-0.5 text-xs font-semibold text-on-gold">{pending}</span></div><div className="mt-4 divide-y divide-gunmetal">{Object.entries(d.pending).filter(([,v])=>v>0).map(([k,v])=><Link key={k} to="/admin/moderation" className="flex items-center justify-between py-2.5 text-xs hover:text-gold"><span>{pendingLabel[k]??k}</span><span>{v}</span></Link>)}{pending===0&&<p className="py-6 text-center text-xs text-silver">No outstanding actions.</p>}</div><Link to="/admin/moderation" className="mt-3 flex items-center gap-1 text-xs text-gold">Open central inbox <ArrowUpRight className="size-3"/></Link></Card></div>
      {d.restrictions>0&&<Card className="flex items-center gap-4 border-amber-400/20 p-4"><AlertCircle className="size-5 text-gold"/><p className="flex-1 text-sm">{d.restrictions} active account restriction{d.restrictions===1?'':'s'}.</p><Link to="/admin/members" className="text-xs text-gold">Review members</Link></Card>}
    </>}
  </AdminPage>
}

export function AdminPage({title,subtitle,children}:{title:string;subtitle?:string;children:React.ReactNode}){
  return <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-7 lg:px-8 lg:py-10"><header><p className="text-[0.62rem] font-semibold uppercase tracking-[0.22em] text-gold">Administration Centre</p><h1 className="mt-2 text-2xl font-semibold lg:text-3xl">{title}</h1>{subtitle&&<p className="mt-2 max-w-3xl text-sm leading-relaxed text-silver">{subtitle}</p>}</header>{children}</div>
}
