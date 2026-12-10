import { useId } from 'react'
import { cn } from '@/lib/asset'

/**
 * KM monogram. A K and an M share a single stroke where the K's arm and leg
 * meet the M's left stem, framed by a diamond (belah ketupat) with four
 * pucuk-rebung points — a restrained nod to songket geometry.
 */
export function Logo({ size = 48, animated = false, className }: { size?: number; animated?: boolean; className?: string }) {
  const id = useId()
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label="Kita Melayu"
      className={cn(animated && 'logo-draw', className)}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--km-platinum)" />
          <stop offset="0.55" stopColor="var(--km-gold)" />
          <stop offset="1" stopColor="var(--km-platinum)" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${id})`} strokeLinecap="round" strokeLinejoin="round">
        <path className="logo-frame" d="M32 3 L61 32 L32 61 L3 32 Z" strokeWidth="1.2" />
        <path className="logo-frame" d="M32 8.5 L55.5 32 L32 55.5 L8.5 32 Z" strokeWidth="0.6" opacity="0.55" />
        <path className="logo-frame" d="M32 0.5 L33.6 3 L32 5.5 L30.4 3 Z M63.5 32 L61 33.6 L58.5 32 L61 30.4 Z M32 63.5 L30.4 61 L32 58.5 L33.6 61 Z M0.5 32 L3 30.4 L5.5 32 L3 33.6 Z" strokeWidth="0.8" />
        <path className="logo-mark" d="M18 21 V43" strokeWidth="2.4" />
        <path className="logo-mark" d="M18 33.5 L29 21" strokeWidth="2.4" />
        <path className="logo-mark" d="M22.2 28.8 L29 43" strokeWidth="2.4" />
        <path className="logo-mark" d="M29 43 V21 L37.5 33 L46 21 V43" strokeWidth="2.4" />
      </g>
    </svg>
  )
}

export function Wordmark({ className, tagline = true }: { className?: string; tagline?: boolean }) {
  return (
    <div className={cn('flex flex-col', className)}>
      <span className="font-brand text-[0.95rem] tracking-[0.14em] text-pearl sm:text-[1.05rem] sm:tracking-[0.22em]">KITA MELAYU</span>
      {tagline && <span className="mt-0.5 text-[0.62rem] uppercase tracking-[0.28em] text-silver">Uniting all Sri Lankan Malays</span>}
    </div>
  )
}
