import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/Field'
import { Check, Select } from '@/components/ui/FormBits'
import { Sheet } from '@/components/ui/Sheet'
import { fmtDate, fullName } from '@/lib/genealogy'
import { rootsService, type Person, type PublicRecord } from '@/services/roots'
import { Note } from './shared'

const line = (r: Partial<PublicRecord & Person>) => ({
  Born: [fmtDate(r.birth_year, null, null, r.birth_qual), r.birth_place].filter(Boolean).join(' · '),
  Died: [fmtDate(r.death_year, null, null, r.death_qual), r.death_place].filter(Boolean).join(' · '),
  Burial: r.burial_place ?? '',
  'Ancestral home': [r.ancestral_village, r.ancestral_district, r.ancestral_country].filter(Boolean).join(', '),
  'Also known as': [r.birth_surname, ...(r.alt_names ?? [])].filter(Boolean).join(', '),
  Occupation: r.occupation ?? '',
  Parents: (r as PublicRecord).parents?.join(', ') ?? '',
  Spouses: (r as PublicRecord).spouses?.join(', ') ?? '',
  Sources: (r as PublicRecord).sources?.map((s) => s.title).join(', ') ?? '',
})

/** Side-by-side comparison of two historical records (only fields each family authorised). */
export function CompareRecords({ mine, theirs, mineLabel = 'Your record', theirsLabel = 'Their record' }: { mine: Partial<Person>; theirs: PublicRecord; mineLabel?: string; theirsLabel?: string }) {
  const a = line(mine), b = line(theirs)
  const keys = (Object.keys(a) as (keyof typeof a)[]).filter((k) => a[k] || b[k])
  return (
    <div className="overflow-hidden rounded-2xl border border-gunmetal">
      <div className="grid grid-cols-2 divide-x divide-gunmetal border-b border-gunmetal bg-obsidian/60">
        <div className="px-3.5 py-2.5"><p className="text-[0.58rem] uppercase tracking-[0.18em] text-silver">{mineLabel}</p><p className="text-sm font-medium">{fullName(mine)}</p></div>
        <div className="px-3.5 py-2.5"><p className="text-[0.58rem] uppercase tracking-[0.18em] text-silver">{theirsLabel}</p><p className="text-sm font-medium">{fullName(theirs)}</p></div>
      </div>
      {keys.map((k) => (
        <div key={k} className="border-b border-gunmetal last:border-0">
          <p className="px-3.5 pt-2 text-[0.56rem] uppercase tracking-[0.18em] text-gold/80">{k}</p>
          <div className="grid grid-cols-2 divide-x divide-gunmetal text-xs">
            <p className="px-3.5 pb-2 pt-0.5 text-pearl">{a[k] || '—'}</p>
            <p className="px-3.5 pb-2 pt-0.5 text-pearl">{b[k] || '—'}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

export function Reasons({ reasons, strength }: { reasons: string[]; strength?: 'possible' | 'strong' }) {
  return (
    <div>
      {strength && <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">{strength === 'strong' ? 'Several strong matching details' : 'Some matching details'}</p>}
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {reasons.map((r) => (
          <li key={r} className="rounded-pill border border-gunmetal px-2 py-0.5 text-[0.68rem] text-silver">{r}</li>
        ))}
      </ul>
    </div>
  )
}

/** Asks the other family to confirm that two records describe the same individual. */
export function RequestLinkSheet({ open, onClose, candidate, fromOptions, defaultFrom, onSent }: { open: boolean; onClose: () => void; candidate: PublicRecord | null; fromOptions?: Person[]; defaultFrom?: Person | null; onSent: () => void }) {
  const [from, setFrom] = useState('')
  const [message, setMessage] = useState('')
  const [allow, setAllow] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!open) return
    setFrom(defaultFrom?.id ?? '')
    setMessage('')
    setAllow(true)
    setError(undefined)
  }, [open, defaultFrom])
  if (!candidate) return null
  const mine = defaultFrom ?? fromOptions?.find((p) => p.id === from) ?? null
  return (
    <Sheet open={open} onClose={onClose} title="Request a family connection">
      <div className="flex flex-col gap-4">
        {!defaultFrom && (
          <Select label="Which of your ancestors is this?" value={from} onChange={setFrom} placeholder="Choose a deceased ancestor from a tree you own" options={(fromOptions ?? []).map((p) => p.id)} labels={Object.fromEntries((fromOptions ?? []).map((p) => [p.id, `${fullName(p)}${p.birth_year ? ` (${p.birth_year})` : ''}`]))} />
        )}
        {mine && <CompareRecords mine={mine} theirs={candidate} />}
        <TextArea label="Message to the other family (optional)" value={message} onChange={setMessage} rows={3} placeholder="Why you believe these are the same person, and any sources you have" />
        <Check checked={allow} onChange={setAllow}>Allow this connection to be used in consented relationship comparisons (you can change this later)</Check>
        <Note>The other owner will see your ancestor’s record and your name. Both owners must approve; neither tree is merged, transferred or opened to the other family.</Note>
        {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button
          block
          loading={busy}
          onClick={async () => {
            const fid = defaultFrom?.id ?? from
            if (!fid) return setError('Choose one of your ancestors.')
            setBusy(true)
            try {
              await rootsService.requestLink(fid, candidate.id, message, allow)
              onSent()
              onClose()
            } catch (e) {
              setError((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          Send connection request
        </Button>
      </div>
    </Sheet>
  )
}
