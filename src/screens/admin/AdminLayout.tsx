import { NavLink, Navigate, Outlet } from 'react-router'
import { Activity, BellRing, Blocks, ClipboardCheck, FileClock, HardDrive, LayoutDashboard, Settings, ShieldCheck, UserCog, Users } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Songket } from '@/components/brand/Songket'
import { cn } from '@/lib/asset'
import { isAdmin, isStaff } from '@/lib/roles'

const items=[
  ['/admin','Overview',LayoutDashboard,false],
  ['/admin/members','Members',Users,true],
  ['/admin/roles','Roles & permissions',UserCog,true],
  ['/admin/approvals','Pending approvals',ClipboardCheck,false],
  ['/admin/moderation','Moderation',ShieldCheck,false],
  ['/admin/announcements','Announcements',BellRing,true],
  ['/admin/modules','Modules',Blocks,true],
  ['/admin/settings','Settings',Settings,true],
  ['/admin/audit','Audit history',FileClock,true],
  ['/admin/health','System health',Activity,true],
  ['/admin/storage','Storage management',HardDrive,true],
] as const

export function AdminLayout(){
  const {session}=useApp(),roles=session?.user?.roles
  if(!session?.user||(!isStaff(roles)&&!roles?.includes('verified_rep')))return <Navigate to="/" replace/>
  const admin=isAdmin(roles)
  return <div className="min-h-[calc(100dvh-5rem)] lg:flex">
    <aside className="relative border-b border-gunmetal bg-carbon/70 lg:sticky lg:top-0 lg:h-dvh lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r">
      <Songket opacity={0.035}/><div className="relative px-5 py-5 lg:px-6 lg:py-8"><p className="text-[0.62rem] font-semibold uppercase tracking-[0.25em] text-gold">Kita Melayu</p><h1 className="mt-1 font-brand text-lg tracking-wide">Administration Centre</h1><p className="mt-1 text-[0.68rem] text-silver">Uniting all Sri Lankan Malays</p>
      <nav className="no-scrollbar -mx-2 mt-5 flex gap-1 overflow-x-auto px-2 lg:flex-col lg:overflow-visible">{items.filter(([, , ,onlyAdmin])=>admin||!onlyAdmin).map(([to,label,Icon])=><NavLink key={to} to={to} end={to==='/admin'} className={({isActive})=>cn('flex h-10 shrink-0 items-center gap-3 rounded-xl px-3 text-xs transition-colors lg:w-full',isActive?'bg-gold/10 text-gold':'text-silver hover:bg-pearl/[0.03] hover:text-pearl')}><Icon className="size-4"/>{label}</NavLink>)}</nav>
      </div>
    </aside><main className="min-w-0 flex-1"><Outlet/></main>
  </div>
}
