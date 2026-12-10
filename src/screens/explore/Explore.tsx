import { useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { Building2, ChevronRight, GitFork, Search, Sparkles, UserRound, X } from 'lucide-react'
import { MODULES, isUpcoming, moduleHref } from '@/data/modules'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Songket } from '@/components/brand/Songket'
import { Button } from '@/components/ui/Button'
import { Card, Chip, EmptyState, Eyebrow } from '@/components/ui/primitives'
import { NotFound } from '@/screens/NotFound'
import { useAsync } from '@/hooks/useAsync'
import { adminService } from '@/services/admin'

const GROUPS = ['All', 'Community', 'Heritage', 'Life', 'Services'] as const
const REGISTRY_KEY: Record<string,string>={associations:'organisations','family-tree':'roots',groups:'community'}

export function Explore() {
  const [q, setQ] = useState('')
  const [group, setGroup] = useState<(typeof GROUPS)[number]>('All')
  const registry=useAsync(adminService.modules)
  const organisations=registry.data?.find(x=>x.key==='organisations')
  const roots=registry.data?.find(x=>x.key==='roots')
  const list = useMemo(
    () =>
      MODULES.filter((m) => {
        const live=registry.data?.find(x=>x.key===(REGISTRY_KEY[m.slug]??m.slug))
        return live?.visible!==false&&(group === 'All' || m.group === group) && [m.title,m.short,m.description,m.group].join(' ').toLowerCase().includes(q.trim().toLowerCase())
      }),
    [q, group,registry.data],
  )

  return (
    <div className="pt-safe">
      <Page className="pt-6 lg:pt-10">
        <Eyebrow>Explore</Eyebrow>
        <h1 className="mt-1 text-[1.85rem] font-semibold">Everything Kita</h1><p className="mt-2 text-sm leading-relaxed text-silver">Discover your community, heritage and everyday services.</p>
        <div className="mt-6 flex h-[3.25rem] items-center gap-3 rounded-2xl border border-gunmetal bg-carbon px-4 focus-within:border-gold/50">
          <Search className="size-4 shrink-0 text-silver" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search services, heritage, people…" className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-silver/70" aria-label="Search" />
          {q&&<button type="button" aria-label="Clear search" onClick={()=>setQ('')} className="grid size-10 shrink-0 place-items-center rounded-lg text-silver"><X className="size-4"/></button>}
        </div>
        <div className="no-scrollbar -mx-5 mt-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:px-0">
          {GROUPS.map((g) => (
            <Chip key={g} active={g === group} onClick={() => setGroup(g)}>
              {g}
            </Chip>
          ))}
        </div>

        {list.some(m=>m.slug==='associations')&&organisations?.visible!==false&&<Link to="/associations" className="mt-7 block">
          <Card gold className="flex items-center gap-4 p-5">
            <Songket opacity={0.05} />
            <div className="relative grid size-12 shrink-0 place-items-center rounded-2xl border hairline-gold bg-obsidian">
              <Building2 className="size-5 text-gold" strokeWidth={1.4} />
            </div>
            <div className="relative min-w-0 flex-1">
              <p className="text-[0.95rem] font-medium">Organisations & Associations</p>
              <p className="mt-0.5 text-xs leading-relaxed text-silver">Register, join or manage organisations and host community events.</p>
            </div>
            <ChevronRight className="relative size-4 text-gold" />
          </Card>
        </Link>}

        {list.some(m=>m.slug==='family-tree')&&roots?.visible!==false&&<Link to="/roots" className="mt-3 block">
          <Card gold className="flex items-center gap-4 p-5">
            <Songket opacity={0.05} />
            <div className="relative grid size-12 shrink-0 place-items-center rounded-2xl border hairline-gold bg-obsidian">
              <GitFork className="size-5 text-gold" strokeWidth={1.4} />
            </div>
            <div className="relative min-w-0 flex-1">
              <p className="text-[0.95rem] font-medium">Family Roots</p>
              <p className="mt-0.5 text-xs leading-relaxed text-silver">Discover family branches, record your heritage and connect through confirmed family relationships.</p>
            </div>
            <ChevronRight className="relative size-4 text-gold" />
          </Card>
        </Link>}

        <div className="mt-4 grid gap-3 pb-10 sm:grid-cols-2">
          {!q.trim()&&(group==='All'||group==='Community')&&registry.data?.find(x=>x.key==='community')?.visible!==false&&<Link to="/connections"><Card className="flex h-full items-center gap-3 p-4"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gold/10"><UserRound className="size-5 text-gold"/></span><span className="min-w-0 flex-1"><span className="block font-medium">Find members</span><span className="block text-xs text-silver">Search community profiles and connect.</span></span><ChevronRight className="size-4 shrink-0 text-gold"/></Card></Link>}
          {list.filter(m=>!['associations','family-tree'].includes(m.slug)).map((m) => {
            const { slug, title, description, icon: Icon } = m
            const live=registry.data?.find(x=>x.key===(REGISTRY_KEY[slug]??slug))
            const unavailable=live?.status==='maintenance'||live?.status==='coming_soon'
            return (
            <Link key={slug} to={moduleHref(m)} className="group">
              <Card className="flex h-full items-center gap-4 p-4 transition-all duration-300 hover:border-gold/40 active:scale-[0.99]">
                <div className="grid size-12 shrink-0 place-items-center rounded-2xl border border-gunmetal bg-obsidian">
                  <Icon className="size-5 text-gold" strokeWidth={1.4} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 break-words text-[0.92rem] font-medium text-pearl">
                    {title}
                    {(isUpcoming(m)||unavailable) && <span className="rounded-pill border border-gunmetal px-2 py-0.5 text-[0.55rem] font-medium uppercase tracking-[0.14em] text-silver">{live?.status==='maintenance'?'Maintenance':'Upcoming'}</span>}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-silver">{description}</p>
                </div>
                <ChevronRight className="size-4 shrink-0 text-silver transition-transform group-hover:translate-x-0.5 group-hover:text-gold" />
              </Card>
            </Link>
            )
          })}
          {list.length === 0 && (
            <div className="sm:col-span-2">
              <EmptyState icon={<Search className="size-5" strokeWidth={1.5} />} title="No results" body={`Nothing matches “${q}”. Try a different word.`} />
            </div>
          )}
        </div>
      </Page>
    </div>
  )
}

/** Placeholder for modules scheduled for the next incremental releases. */
export function ModulePreview() {
  const { slug } = useParams()
  const mod = MODULES.find((m) => m.slug === slug)
  if (!mod) return <NotFound />
  if (mod.path) return <Navigate to={mod.path} replace />
  const Icon = mod.icon
  return (
    <>
      <PageHeader title={mod.title} />
      <Page className="py-10">
        <Card gold className="px-7 py-12 text-center">
          <Songket opacity={0.05} />
          <div className="relative">
            <div className="mx-auto grid size-20 place-items-center rounded-full border hairline-gold">
              <Icon className="size-8 text-gold" strokeWidth={1.2} />
            </div>
            <h2 className="mt-7 font-brand text-2xl tracking-wide">{mod.title}</h2>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-silver">{mod.description}</p>
            <p className="mx-auto mt-8 inline-flex items-center gap-2 rounded-pill border border-gunmetal px-4 py-2 text-xs text-silver">
              <Sparkles className="size-3.5 text-gold" /> Arriving in an upcoming release
            </p>
            <div className="mt-8">
              <Link to="/explore">
                <Button variant="outline">Back to Explore</Button>
              </Link>
            </div>
          </div>
        </Card>
      </Page>
    </>
  )
}
