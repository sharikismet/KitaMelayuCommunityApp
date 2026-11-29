import { Link } from 'react-router'
import { Building2, MapPin, Users } from 'lucide-react'
import { ROLE_LABEL, type Association, type Membership } from '@/services/associations'
import { Songket } from '@/components/brand/Songket'
import { Card, Verified } from '@/components/ui/primitives'
import { cn } from '@/lib/asset'

export function AssocLogo({ a, url, size = 56, className }: { a: Pick<Association, 'name'>; url?: string; size?: number; className?: string }) {
  return (
    <div className={cn('grid shrink-0 place-items-center overflow-hidden rounded-2xl border border-gunmetal bg-gradient-to-br from-graphite to-carbon', className)} style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" className="size-full object-cover" /> : <Building2 className="text-gold" style={{ width: size * 0.4, height: size * 0.4 }} strokeWidth={1.3} />}
    </div>
  )
}

export function AssocCover({ url, className }: { url?: string; className?: string }) {
  return (
    <div className={cn('relative overflow-hidden bg-gradient-to-br from-graphite via-carbon to-obsidian', className)}>
      {url ? <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <Songket opacity={0.07} />}
      <div className="absolute inset-0 bg-gradient-to-t from-obsidian/80 to-transparent" />
    </div>
  )
}

export function AssociationCard({ a, logo }: { a: Association; logo?: string }) {
  return (
    <Link to={`/associations/${a.id}`} className="block">
      <Card className="flex items-center gap-4 p-4 transition-colors hover:border-gold/40">
        <AssocLogo a={a} url={logo} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-medium">
            <span className="truncate">{a.name}</span>
            {a.verified && <Verified className="size-3.5" />}
          </p>
          <p className="mt-0.5 flex items-center gap-3 text-xs text-silver">
            {a.district && (
              <span className="flex items-center gap-1">
                <MapPin className="size-3" /> {a.district}
              </span>
            )}
            <span className="flex items-center gap-1">
              <Users className="size-3" /> {a.member_count} members · {a.follower_count} followers
            </span>
          </p>
        </div>
      </Card>
    </Link>
  )
}

export const ORG_TITLE = 'Organisations & Associations'
export const ORG_DESCRIPTION = 'Register, join or manage organisations and host community events.'

/** The three-step path from registration to hosting events. */
export function OnboardingSteps({ className, compact }: { className?: string; compact?: boolean }) {
  const steps = [
    ['Register your organisation', 'Tell us about your association, club or society. You become its owner.'],
    ['One-time platform verification', 'A Kita administrator verifies the organisation once before it appears publicly.'],
    ['Appoint your officers', 'As owner, appoint a president, secretary, treasurer, committee and event organisers.'],
    ['Create & publish events', 'Your officers draft and publish events independently — no further approval needed.'],
  ]
  return (
    <ol className={cn('grid gap-3', !compact && 'sm:grid-cols-2', className)}>
      {steps.map(([title, body], i) => (
        <li key={title} className="rounded-card border border-gunmetal bg-carbon p-4">
          <span className="grid size-7 place-items-center rounded-full border hairline-gold font-display text-xs font-semibold text-gold">{i + 1}</span>
          <p className="mt-3 text-sm font-medium text-pearl">{title}</p>
          <p className="mt-1 text-xs leading-relaxed text-silver">{body}</p>
        </li>
      ))}
    </ol>
  )
}

/** Verification status of the organisation itself. */
export function OrgStatusBadge({ status }: { status: Association['status'] }) {
  const [label, tone] =
    status === 'approved'
      ? ['Verified', 'border-gold/50 text-gold']
      : status === 'pending'
        ? ['Awaiting verification', 'border-gunmetal text-silver']
        : status === 'cancelled'
          ? ['Suspended', 'border-amber-400/40 text-amber-300 light:text-amber-700']
          : ['Not verified', 'border-red-400/40 text-red-300 light:text-red-700']
  return <span className={cn('inline-flex shrink-0 rounded-pill border px-2.5 py-1 text-[0.58rem] font-medium uppercase tracking-[0.14em]', tone)}>{label}</span>
}

/** The member's standing inside one organisation (not a platform role). */
export const membershipLabel = (m: Membership) => (m.status === 'pending' ? 'Membership requested' : `Your role here: ${ROLE_LABEL[m.role]}`)
