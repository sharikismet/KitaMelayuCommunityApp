import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/asset'

type Variant = 'primary' | 'outline' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

const variants: Record<Variant, string> = {
  primary:
    'bg-gradient-to-b from-platinum to-gold text-on-gold shadow-[0_10px_30px_-12px_rgb(201_170_115/0.55)] hover:brightness-105',
  outline: 'border border-gold/40 text-gold hover:border-gold hover:bg-gold/5',
  ghost: 'text-pearl hover:bg-pearl/5',
  danger: 'border border-red-400/40 text-red-300 hover:bg-red-400/10 light:text-red-700',
}
const sizes: Record<Size, string> = {
  sm: 'min-h-10 px-3.5 py-2 text-[0.8rem]',
  md: 'min-h-12 px-5 py-2.5 text-[0.9rem]',
  lg: 'min-h-14 px-6 py-3 text-[0.95rem]',
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: ReactNode
  block?: boolean
}

export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = 'primary', size = 'md', loading, icon, block, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'relative inline-flex min-w-0 max-w-full select-none items-center justify-center gap-2 rounded-pill text-center leading-snug font-display font-semibold transition-colors duration-200 ease-lux active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50',
        variants[variant],
        sizes[size],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : icon}
      {children}
    </button>
  )
})

export function IconButton({
  label,
  children,
  className,
  dot,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; dot?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        'relative grid size-11 place-items-center rounded-full border border-gunmetal bg-carbon text-pearl transition-all duration-300 hover:border-gold/40 active:scale-95',
        className,
      )}
      {...rest}
    >
      {children}
      {dot && <span className="absolute right-2.5 top-2.5 size-2 rounded-full bg-gold ring-2 ring-carbon" />}
    </button>
  )
}
