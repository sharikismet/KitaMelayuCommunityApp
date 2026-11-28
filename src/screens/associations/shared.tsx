import { Link } from 'react-router'
import { Building2, MapPin, Users } from 'lucide-react'
import type { Association } from '@/services/associations'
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
