import { useId, useState, type ReactNode } from 'react'
import { Button } from './Button'
import { TextArea } from './Field'
import { Sheet } from './Sheet'
import { cn } from '@/lib/asset'

/** Shared form and detail building blocks used across modules. */
export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-[0.82rem] font-semibold tracking-wide text-gold">{title}</h2>
      {hint && <p className="mt-1 text-xs leading-relaxed text-silver">{hint}</p>}
      <div className="mt-3 flex min-w-0 flex-col gap-4">{children}</div>
    </section>
  )
}

export function Select({ label, value, onChange, options, error, placeholder, labels }: { label: string; value: string; onChange: (v: string) => void; options: string[]; error?: string; placeholder: string; labels?: Record<string, string> }) {
  const id=useId()
  const errorId=id+'-error'
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-2 block text-[0.8rem] font-medium leading-snug text-pearl">{label}</label>
        <select
          id={id}
          value={value}
          aria-invalid={!!error}
          aria-describedby={error?errorId:undefined}
          onChange={(e) => onChange(e.target.value)}
          className={cn('min-h-[3.25rem] w-full min-w-0 rounded-xl border bg-graphite px-3.5 text-base normal-case tracking-normal text-pearl outline-none focus:border-gold focus:ring-2 focus:ring-gold/10', error ? 'border-red-400/60' : 'border-gunmetal')}
        >
          <option value="">{placeholder}</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {labels?.[o] ?? o}
            </option>
          ))}
        </select>
      {error && <p id={errorId} className="mt-1.5 text-xs text-red-300 light:text-red-700">{error}</p>}
    </div>
  )
}

export function Segmented({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div role="radiogroup" aria-label={label}>
      <p className="mb-2 text-[0.8rem] font-medium leading-snug text-pearl">{label}</p>
      <div className="grid gap-1 rounded-xl border border-gunmetal bg-graphite p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={cn('min-h-11 min-w-0 break-words rounded-lg px-1.5 py-2 text-[0.78rem] leading-snug font-medium transition-colors', value === v ? 'bg-carbon text-gold shadow-[inset_0_0_0_1px_rgb(201_170_115/0.4)]' : 'text-silver hover:text-pearl')}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

export function Check({ checked, onChange, error, children }: { checked: boolean; onChange: (v: boolean) => void; error?: string; children: ReactNode }) {
  return (
    <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-silver">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[var(--km-gold)]" />
      <span>
        {children}
        {error && <span className="mt-1 block text-xs text-red-300 light:text-red-700">{error}</span>}
      </span>
    </label>
  )
}

/** A sheet asking for a reason/note before a consequential action. */
export function ReasonSheet({
  open,
  onClose,
  title,
  description,
  label = 'Reason',
  confirm,
  tone = 'primary',
  required = true,
  onConfirm,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  label?: string
  confirm: string
  tone?: 'primary' | 'danger'
  required?: boolean
  onConfirm: (note: string) => Promise<void>
  children?: ReactNode
}) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const submit = async () => {
    if (required && note.trim().length < 5) return setError('Please write at least a few words.')
    setBusy(true)
    setError(undefined)
    try {
      await onConfirm(note.trim())
      setNote('')
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-5">
        {description && <p className="text-sm leading-relaxed text-silver">{description}</p>}
        {children}
        <TextArea label={required ? label : `${label} (optional)`} value={note} onChange={setNote} rows={3} />
        {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} block loading={busy} onClick={submit}>
          {confirm}
        </Button>
      </div>
    </Sheet>
  )
}

export function DetailRow({ icon, label, children, action }: { icon: ReactNode; label: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex gap-4 px-5 py-4">
      <span className="mt-0.5 text-gold">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[0.64rem] font-semibold uppercase tracking-[0.2em] text-silver">{label}</p>
        <div className="mt-1 text-[0.92rem] leading-relaxed text-pearl">{children}</div>
      </div>
      {action}
    </div>
  )
}
