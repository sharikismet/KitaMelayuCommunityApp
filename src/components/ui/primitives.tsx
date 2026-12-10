import type { HTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router'
import { BadgeCheck, ChevronRight, CloudOff, Inbox, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/asset'
import { Button } from './Button'

export function Card({ className, gold, ...rest }: HTMLAttributes<HTMLDivElement> & { gold?: boolean }) {
  return (
    <div
      className={cn(
        'relative min-w-0 overflow-hidden rounded-card border bg-carbon',
        gold ? 'hairline-gold shadow-gold' : 'border-gunmetal',
        className,
      )}
      {...rest}
    />
  )
}

export function SectionHeader({ title, to, action = 'See all', className }: { title: string; to?: string; action?: string; className?: string }) {
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-3', className)}>
      <h2 className="min-w-0 break-words text-[1.08rem] leading-snug font-semibold text-pearl">{title}</h2>
      {to && (
        <Link to={to} className="flex min-h-10 shrink-0 items-center gap-0.5 text-[0.8rem] font-medium text-gold transition-opacity hover:opacity-80">
          {action}
          <ChevronRight className="size-3.5" />
        </Link>
      )}
    </div>
  )
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-[0.65rem] font-semibold uppercase tracking-[0.24em] text-gold', className)}>{children}</p>
}

export function DemoBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-pill border border-gunmetal bg-graphite/70 px-2.5 py-1 text-[0.6rem] font-medium uppercase tracking-[0.18em] text-silver',
        className,
      )}
    >
      <span className="size-1 rounded-full bg-gold" />
      Demo content
    </span>
  )
}

export function Verified({ className }: { className?: string }) {
  return <BadgeCheck aria-label="Verified" className={cn('size-4 shrink-0 text-gold', className)} strokeWidth={1.8} />
}

export function Avatar({ initials, src, size = 44, gold, className }: { initials: string; src?: string | null; size?: number; gold?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-full border bg-gradient-to-br from-graphite to-carbon font-brand text-gold',
        gold ? 'border-gold/60' : 'border-gunmetal',
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {src ? <img src={src} alt="" className="size-full rounded-full object-cover" /> : initials}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'animate-shimmer rounded-xl bg-[linear-gradient(90deg,var(--km-carbon)_0%,var(--km-graphite)_50%,var(--km-carbon)_100%)] bg-[length:200%_100%]',
        className,
      )}
    />
  )
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-center px-4 py-10 text-center sm:px-6 sm:py-12">
      <div className="mb-5 grid size-14 place-items-center rounded-full border hairline-gold text-gold">
        {icon ?? <Inbox className="size-5" strokeWidth={1.5} />}
      </div>
      <h3 className="text-base font-semibold text-pearl">{title}</h3>
      {body && <p className="mt-2 max-w-sm break-words text-sm leading-relaxed text-silver">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function ErrorState({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  const offline = typeof navigator !== 'undefined' && !navigator.onLine
  return (
    <EmptyState
      icon={offline ? <CloudOff className="size-5" strokeWidth={1.5} /> : <RotateCcw className="size-5" strokeWidth={1.5} />}
      title={offline ? 'You are offline' : 'Something went wrong'}
      body={offline ? 'Reconnect to load the latest from the community.' : message ?? 'We could not load this section.'}
      action={
        onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        )
      }
    />
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-8 w-13 shrink-0 rounded-pill border transition-colors duration-300',
        checked ? 'border-gold/70 bg-gold/25' : 'border-gunmetal bg-graphite',
      )}
    >
      <span
        className={cn(
          'absolute top-1/2 size-6 -translate-y-1/2 rounded-full transition-all duration-300 ease-lux',
          checked ? 'left-[calc(100%-1.7rem)] bg-gold' : 'left-1 bg-silver',
        )}
      />
    </button>
  )
}

export function Chip({ active, children, onClick }: { active?: boolean; children: ReactNode; onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={!!active}
      onClick={onClick}
      className={cn(
        'min-h-10 shrink-0 rounded-pill border px-4 text-[0.78rem] font-medium transition-all duration-300',
        active ? 'border-gold/70 bg-gold/10 text-gold' : 'border-gunmetal text-silver hover:text-pearl',
      )}
    >
      {children}
    </button>
  )
}
