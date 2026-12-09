import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import {
  Archive, BadgeCheck, Calculator, ChevronRight, Clock, Download, GitBranch, HeartHandshake, Inbox, Link2, MapPin, Network, Plus, Search, Shield, ShieldCheck, Sparkles, Users,
} from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Page } from '@/components/layout/PageHeader'
import { Songket } from '@/components/brand/Songket'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, ErrorState, Eyebrow, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { isStaff } from '@/lib/roles'
import { fullName, lifespan } from '@/lib/genealogy'
import { rootsService, type TreeInfo } from '@/services/roots'
import { GENEALOGY_DISCLAIMER, Note, PersonAvatar, RootsKeyed, RoleIcon, StatTile, roleLabel } from './shared'

export function RootsHome() {
  return (
    <RootsKeyed>
      <Dashboard />
    </RootsKeyed>
  )
}

function Dashboard() {
  const { session } = useApp()
  const [surname,setSurname]=useState('')
  const nav=useNavigate()
  const q = useAsync(() => rootsService.dashboard(), [])
  const d = q.data
  const mine = d?.trees.filter((t) => t.role === 'owner') ?? []
  const shared = d?.trees.filter((t) => t.role !== 'owner') ?? []
  const pendingTotal = d ? d.pending.invitations + d.pending.connection_requests + d.pending.comparisons : 0
  const tools: { to: string; title: string; body: string; icon: React.ReactNode; count?: number }[] = [
    { to: '/roots/discover', title: 'Discover potential relatives', body: 'Historical records from other families that may match your ancestors.', icon: <Sparkles className="size-4" />, count: d?.pending.suggestions },
    { to: '/roots/discover?tab=search', title: 'Discover shared ancestors', body: 'Search authorised deceased ancestors across Sri Lankan Malay families.', icon: <Search className="size-4" /> },
    { to: '/roots/invitations', title: 'Family invitations', body: 'Collaboration invitations, ownership transfers and record links.', icon: <Inbox className="size-4" />, count: d ? d.pending.invitations : undefined },
    { to: '/roots/connections', title: 'Pending tree connections', body: 'Review and respond to requests to connect records.', icon: <Link2 className="size-4" />, count: d?.pending.connection_requests },
    { to: '/roots/connections?tab=confirmed', title: 'Confirmed family connections', body: 'Records confirmed by both families, and your connected network.', icon: <Network className="size-4" />, count: d?.confirmed_connections },
    { to: '/roots/related', title: 'How are we related?', body: 'Compare family records with another consenting member.', icon: <HeartHandshake className="size-4" />, count: d?.pending.comparisons },
    { to: '/roots/calculator', title: 'Relationship calculator', body: 'Calculate the recorded relationship between two people.', icon: <Calculator className="size-4" /> },
    { to: '/roots/archive', title: 'Family heritage archive', body: 'Photographs, letters, documents, memories and recordings.', icon: <Archive className="size-4" /> },
    { to: '/roots/timeline', title: 'Family history timeline', body: 'Births, marriages, migrations and milestones in order.', icon: <Clock className="size-4" /> },
    { to: '/roots/places', title: 'Ancestral locations', body: 'Villages, districts and migrations your family recorded.', icon: <MapPin className="size-4" /> },
    { to: '/roots/gedcom', title: 'Import & export', body: 'GEDCOM files from other genealogy software.', icon: <Download className="size-4" /> },
    { to: '/roots/privacy', title: 'Privacy & sharing', body: 'Discovery, comparisons, your account links and requests.', icon: <Shield className="size-4" /> },
    ...(isStaff(session?.kind === 'user' ? session.user.roles : []) ? [{ to: '/roots/moderation', title: 'Family Roots moderation', body: 'Reports about genealogy records.', icon: <ShieldCheck className="size-4" /> }] : []),
  ]
  return (
    <div className="pt-safe">
      <Page className="pt-8 pb-12 lg:pt-12">
        <Card gold className="px-6 py-8">
          <Songket opacity={0.06} />
          <div className="relative">
            <Eyebrow>Family Roots</Eyebrow>
            <h1 className="mt-2 font-brand text-[1.9rem] leading-tight tracking-wide">Our family, our heritage</h1>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-silver">Build your family tree, discover shared surnames and connect historical branches across Sri Lankan Malay families.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/roots/new"><Button icon={<Plus className="size-4" />}>Create a family tree</Button></Link>
              {pendingTotal > 0 && <Link to="/roots/invitations"><Button variant="outline" icon={<Inbox className="size-4" />}>{pendingTotal} waiting for you</Button></Link>}
            </div>
          </div>
        </Card>

        <form className="mt-5 flex items-center gap-2 rounded-2xl border border-gunmetal bg-carbon p-2" onSubmit={e=>{e.preventDefault();if(surname.trim().length>=2)nav('/roots/discover?tab=directory&surname='+encodeURIComponent(surname.trim()))}}>
          <Search className="ml-2 size-4 shrink-0 text-gold"/><input aria-label="Search family surnames" value={surname} onChange={e=>setSurname(e.target.value)} placeholder="Search surname or maiden name" className="min-w-0 flex-1 bg-transparent text-sm outline-none"/><Button type="submit" size="sm" disabled={surname.trim().length<2}>Search</Button>
        </form>
        {q.loading && !d && <div className="mt-6 grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)}</div>}
        {q.error && <ErrorState message={q.error.message} onRetry={q.reload} />}
        {d && (
          <>
            <section aria-label="Statistics" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatTile value={d.stats.members} label="Family members" icon={<Users className="size-3" />} />
              <StatTile value={d.stats.generations} label="Generations" icon={<GitBranch className="size-3" />} />
              <StatTile value={d.stats.confirmed_relationships} label="Confirmed relationships" icon={<BadgeCheck className="size-3" />} />
              <StatTile value={d.stats.connected_trees} label="Connected trees" icon={<Link2 className="size-3" />} />
              <StatTile value={d.stats.historical_records} label="Historical records" icon={<Archive className="size-3" />} />
              <StatTile value={d.stats.collaborators} label="Collaborators" icon={<Users className="size-3" />} />
            </section>

            {d.trees.length === 0 ? (
              <Card className="mt-6">
                <EmptyState
                  icon={<GitBranch className="size-5" strokeWidth={1.5} />}
                  title="Begin your first family tree"
                  body="Start with yourself, your parents or a grandparent. You don’t need to know your complete ancestry — other families’ records may one day fill the gaps."
                  action={<Link to="/roots/new"><Button>Start guided setup</Button></Link>}
                />
              </Card>
            ) : (
              <>
                <TreeList title="My family trees" trees={mine} empty="You don’t own a tree yet." />
                {shared.length > 0 && <TreeList title="Shared with me" trees={shared} />}
              </>
            )}

            {d.recent.length > 0 && (
              <section className="mt-8">
                <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Recently added family members</h2>
                <Card className="divide-y divide-gunmetal">
                  {d.recent.map((p) => (
                    <Link key={p.id} to={`/roots/trees/${p.tree_id}/people/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-pearl/[0.03]">
                      <PersonAvatar p={p} size={36} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{fullName(p)}</span>
                        <span className="block truncate text-[0.7rem] text-silver">{lifespan(p)} · {p.tree_name}</span>
                      </span>
                      <ChevronRight className="size-4 text-silver" />
                    </Link>
                  ))}
                </Card>
              </section>
            )}

            <section className="mt-8">
              <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Explore Family Roots</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {tools.map((t) => (
                  <Link key={t.to + t.title} to={t.to} className="group">
                    <Card className="flex h-full items-center gap-4 p-4 transition-colors hover:border-gold/40">
                      <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-gunmetal bg-obsidian text-gold">{t.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-[0.9rem] font-medium text-pearl">
                          {t.title}
                          {!!t.count && <span className="rounded-pill bg-gold px-1.5 text-[0.6rem] font-semibold text-on-gold">{t.count}</span>}
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-silver">{t.body}</span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-silver group-hover:text-gold" />
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
            <div className="mt-8"><Note>{GENEALOGY_DISCLAIMER} Shared historical tree previews are available to members with owner permission. Living people and children are protected.</Note></div>
          </>
        )}
      </Page>
    </div>
  )
}

function TreeList({ title, trees, empty }: { title: string; trees: TreeInfo[]; empty?: string }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">{title}</h2>
      {trees.length === 0 && empty && <p className="px-1 text-sm text-silver">{empty}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {trees.map((t) => (
          <Link key={t.id} to={`/roots/trees/${t.id}`}>
            <Card className="h-full p-5 transition-colors hover:border-gold/40">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-display text-base font-semibold">{t.name}</p>
                  <p className="mt-0.5 text-xs capitalize text-silver">{t.branch === 'combined' ? 'Family tree' : `${t.branch} tree`}{t.status === 'archived' && ' · archived'}</p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-pill border border-gold/40 px-2 py-0.5 text-[0.6rem] uppercase tracking-[0.12em] text-gold"><RoleIcon role={t.role} />{roleLabel(t.role)}</span>
              </div>
              <p className="mt-4 text-xs text-silver">
                {t.people ?? 0} people · {t.collaborators ?? 0} collaborators · {t.connections ?? 0} connections
              </p>
              {t.role !== 'owner' && <p className="mt-1 text-[0.7rem] text-silver">Owned by {t.owner_name}</p>}
            </Card>
          </Link>
        ))}
      </div>
    </section>
  )
}
