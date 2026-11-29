import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Building2, Plus, Search, ShieldCheck } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { associationService } from '@/services/associations'
import { DISTRICTS } from '@/data/districts'
import { useAsync } from '@/hooks/useAsync'
import { useMedia } from '@/hooks/useMedia'
import { Page } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, ErrorState, Eyebrow, Skeleton } from '@/components/ui/primitives'
import { AssocLogo, AssociationCard, membershipLabel, OnboardingSteps, OrgStatusBadge, ORG_DESCRIPTION, ORG_TITLE } from './shared'

export function AssociationsDirectory() {
  const { session, signOut } = useApp()
  const uid = session?.user?.id
  const admin = !!session?.user?.roles.includes('admin')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  const [district, setDistrict] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(query), 300)
    return () => clearTimeout(t)
  }, [query])
  const list = useAsync(() => associationService.directory({ q, district }), [q, district])
  const mine = useAsync(() => (uid ? associationService.mine(uid) : Promise.resolve([])), [uid])
  const logos = useMedia([...(list.data ?? []), ...(mine.data ?? []).map((m) => m.association)].map((a) => a.logo_path))

  return (
    <div className="pt-safe">
      <Page className="pt-8 pb-14 lg:pt-12">
        <Eyebrow>Community</Eyebrow>
        <h1 className="mt-2 text-[1.85rem] font-semibold">{ORG_TITLE}</h1>
        <p className="mt-2 text-sm text-silver">{ORG_DESCRIPTION}</p>
        <OnboardingSteps className="mt-6" />

        <div className="mt-6 flex flex-wrap gap-2">
          {session?.kind === 'user' ? (
            <Link to="/associations/new">
              <Button size="sm" icon={<Plus className="size-3.5" />}>
                Register your organisation
              </Button>
            </Link>
          ) : (
            <Link to="/auth/register" onClick={() => void signOut().catch(() => {})}>
              <Button size="sm" icon={<Plus className="size-3.5" />}>
                Create an account to register
              </Button>
            </Link>
          )}
          {admin && (
            <Link to="/associations/moderation">
              <Button size="sm" variant="outline" icon={<ShieldCheck className="size-3.5" />}>
                Organisation verification
              </Button>
            </Link>
          )}
        </div>

        {(mine.data?.length ?? 0) > 0 && (
          <section className="mt-8">
            <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Your organisations</h2>
            <Card className="divide-y divide-gunmetal">
              {mine.data!.map(({ association: a, membership: m }) => (
                <Link key={a.id} to={`/associations/${a.id}`} className="flex items-center gap-3 px-4 py-3">
                  <AssocLogo a={a} url={logos[a.logo_path ?? '']} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{a.name}</p>
                    <p className="text-[0.68rem] text-silver">{membershipLabel(m)}</p>
                  </div>
                  <OrgStatusBadge status={a.status} />
                </Link>
              ))}
            </Card>
          </section>
        )}

        <div className="mt-8 flex gap-2">
          <label className="flex h-[3.25rem] flex-1 items-center gap-3 rounded-2xl border border-gunmetal bg-carbon px-4 focus-within:border-gold/50">
            <Search className="size-4 text-silver" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search organisations" aria-label="Search organisations" className="w-full bg-transparent text-[0.95rem] outline-none placeholder:text-silver/70" />
          </label>
        </div>
        <select value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="District" className="mt-3 h-10 w-full rounded-pill border border-gunmetal bg-carbon px-4 text-[0.82rem] text-pearl outline-none focus:border-gold/50 sm:w-64">
          <option value="">All districts</option>
          {DISTRICTS.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {list.loading && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-card" />)}
          {list.error && (
            <div className="sm:col-span-2">
              <ErrorState message={list.error.message} onRetry={list.reload} />
            </div>
          )}
          {list.data?.length === 0 && (
            <div className="sm:col-span-2">
              <EmptyState icon={<Building2 className="size-5" strokeWidth={1.5} />} title={q || district ? 'No matching organisations' : 'No verified organisations yet'} body={q || district ? 'Try another name or district.' : 'Organisations appear here once an administrator verifies them.'} />
            </div>
          )}
          {list.data?.map((a) => <AssociationCard key={a.id} a={a} logo={logos[a.logo_path ?? '']} />)}
        </div>
      </Page>
    </div>
  )
}
