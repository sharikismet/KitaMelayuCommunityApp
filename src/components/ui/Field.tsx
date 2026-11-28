import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/asset'

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string; icon?: ReactNode }

export const Field = forwardRef<HTMLInputElement, Props>(function Field({ label, error, hint, icon, type, className, ...rest }, ref) {
  const id = useId()
  const [show, setShow] = useState(false)
  const isPassword = type === 'password'
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-2 block text-[0.72rem] font-medium uppercase tracking-[0.16em] text-silver">
        {label}
      </label>
      <div
        className={cn(
          'flex h-[3.25rem] items-center gap-3 rounded-2xl border bg-graphite px-4 transition-colors duration-300 focus-within:border-gold/60',
          error ? 'border-red-400/60' : 'border-gunmetal',
        )}
      >
        {icon && <span className="text-silver">{icon}</span>}
        <input
          ref={ref}
          id={id}
          type={isPassword && show ? 'text' : type}
          aria-invalid={!!error}
          aria-describedby={error || hint ? `${id}-msg` : undefined}
          className="h-full w-full bg-transparent text-[0.95rem] text-pearl outline-none placeholder:text-silver/60"
          {...rest}
        />
        {isPassword && (
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="text-silver hover:text-pearl">
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </div>
      {(error || hint) && (
        <p id={`${id}-msg`} className={cn('mt-1.5 text-[0.75rem]', error ? 'text-red-300 light:text-red-700' : 'text-silver')}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
})

export function TextArea({ label, value, onChange, rows = 4, placeholder }: { label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[0.72rem] font-medium uppercase tracking-[0.16em] text-silver">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full resize-none rounded-2xl border border-gunmetal bg-graphite px-4 py-3.5 text-[0.95rem] leading-relaxed text-pearl outline-none transition-colors placeholder:text-silver/60 focus:border-gold/60"
      />
    </div>
  )
}
