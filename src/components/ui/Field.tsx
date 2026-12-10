import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/asset'

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string; icon?: ReactNode }

export const Field = forwardRef<HTMLInputElement, Props>(function Field({ label, error, hint, icon, type, className, id: suppliedId, ...rest }, ref) {
  const generatedId = useId()
  const id = suppliedId ?? generatedId
  const [show, setShow] = useState(false)
  const isPassword = type === 'password'
  return (
    <div className={cn('min-w-0',className)}>
      <label htmlFor={id} className="mb-2 block text-[0.8rem] font-medium leading-snug text-pearl">
        {label}
      </label>
      <div
        className={cn(
          'flex min-h-[3.25rem] min-w-0 items-center gap-2.5 rounded-xl border bg-graphite px-3.5 transition-colors duration-200 focus-within:border-gold focus-within:ring-2 focus-within:ring-gold/10',
          error ? 'border-red-400/60' : 'border-gunmetal',
        )}
      >
        {icon && <span aria-hidden="true" className="shrink-0 text-silver">{icon}</span>}
        <input
          ref={ref}
          id={id}
          type={isPassword && show ? 'text' : type}
          aria-invalid={!!error}
          aria-describedby={error || hint ? `${id}-msg` : undefined}
          className="h-12 min-w-0 flex-1 bg-transparent text-base text-pearl outline-none placeholder:text-silver/60"
          {...rest}
        />
        {isPassword && (
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="grid size-11 shrink-0 place-items-center rounded-lg text-silver hover:text-pearl">
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </div>
      {(error || hint) && (
        <p id={`${id}-msg`} className={cn('mt-1.5 break-words text-[0.8rem] leading-relaxed', error ? 'text-red-300 light:text-red-700' : 'text-silver')}>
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
      <label htmlFor={id} className="mb-2 block text-[0.8rem] font-medium leading-snug text-pearl">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-w-0 resize-y rounded-xl border border-gunmetal bg-graphite px-3.5 py-3 text-base leading-relaxed text-pearl outline-none transition-colors placeholder:text-silver/60 focus:border-gold focus:ring-2 focus:ring-gold/10"
      />
    </div>
  )
}
