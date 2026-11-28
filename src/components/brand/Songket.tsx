import { useId } from 'react'
import { cn } from '@/lib/asset'

/** Subtle songket-inspired geometric field. Use sparingly. */
export function Songket({ className, opacity = 0.08, scale = 1 }: { className?: string; opacity?: number; scale?: number }) {
  const id = useId()
  const s = 28 * scale
  return (
    <svg aria-hidden className={cn('pointer-events-none absolute inset-0 h-full w-full', className)} style={{ opacity }}>
      <defs>
        <pattern id={id} width={s} height={s} patternUnits="userSpaceOnUse" patternTransform={`scale(${scale})`}>
          <g fill="none" stroke="var(--km-gold)" strokeWidth="0.7">
            <path d="M14 2 L26 14 L14 26 L2 14 Z" />
            <path d="M14 8 L20 14 L14 20 L8 14 Z" />
            <path d="M14 0 V4 M14 24 V28 M0 14 H4 M24 14 H28" />
          </g>
          <circle cx="14" cy="14" r="1.1" fill="var(--km-gold)" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}

/** A thin decorative divider with a central diamond. */
export function GoldRule({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-3', className)} aria-hidden>
      <span className="h-px flex-1 bg-gradient-to-r from-transparent to-gold/40" />
      <span className="size-1.5 rotate-45 border border-gold/70" />
      <span className="h-px flex-1 bg-gradient-to-l from-transparent to-gold/40" />
    </div>
  )
}
