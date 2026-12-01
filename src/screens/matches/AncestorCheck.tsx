import { useState } from 'react'
import { Link } from 'react-router'
import { GitFork } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { rootsService, type AncestorCheck } from '@/services/roots'

export const OUTCOME_TITLE: Record<AncestorCheck['outcome'], string> = {
  shared_ancestor: 'Confirmed shared ancestor found in the recorded genealogy',
  potential: 'Potential connection requiring confirmation',
  none_found: 'No shared ancestor found within the available confirmed records',
  insufficient: 'Insufficient or conflicting genealogy information',
  consent_required: 'Consent required',
  unavailable: 'Comparison unavailable',
}

/**
 * Kita Roots shared-ancestor check for one active introduction. Uses the same server-side engine as
 * Kita Roots, biological ancestry only, with both members' specific consent. Shows a category and
 * generation distance only — never names, records or family trees — and never affects compatibility.
 */
export function AncestorCheckPanel({ introId, name }: { introId: string; name: string }) {
  const [open, setOpen] = useState(false)
  const [r, setR] = useState<AncestorCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const load = async (fn?: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    try {
      if (fn) await fn()
      setR(await rootsService.ancestorCheck(introId))
      setOpen(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-3 rounded-2xl border border-gunmetal px-4 py-3" data-testid="ancestor-check">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm"><GitFork className="size-3.5 text-gold" /> Shared ancestor check</p>
        {!open && <Button size="sm" variant="outline" loading={busy} onClick={() => load()}>Check</Button>}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-300 light:text-red-700">{error}</p>}
      {open && r && (
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">{OUTCOME_TITLE[r.outcome]}</p>
          {r.category && <p className="font-display text-lg font-semibold first-letter:uppercase">{r.category}</p>}
          {r.generations && <p className="text-xs text-silver">Shared ancestor recorded {r.generations.you} generations above you and {r.generations.them} above {name}.</p>}
          {r.explanation && <p className="text-xs leading-relaxed text-silver">{r.explanation}</p>}
          {r.outcome === 'consent_required' && (
            !r.i_allow ? (
              <Link to="/matches/settings" className="text-xs text-gold">Turn on the shared ancestor check in your settings</Link>
            ) : !r.i_consented ? (
              <Button size="sm" className="self-start" loading={busy} onClick={() => load(() => rootsService.ancestorConsent(introId, true))}>I consent to this check with {name}</Button>
            ) : (
              <p className="text-xs text-silver">You have consented. Waiting for {name}.</p>
            )
          )}
          {r.reason === 'link_required' && <Link to="/roots" className="text-xs text-gold">Link your own record in Kita Roots</Link>}
          <div className="flex flex-wrap gap-3">
            {r.i_consented && <button className="text-xs text-silver hover:text-pearl" onClick={() => load(() => rootsService.ancestorConsent(introId, false))}>Withdraw my consent</button>}
            {r.outcome !== 'consent_required' && r.outcome !== 'unavailable' && <button className="text-xs text-gold" onClick={() => load()}>Run again</button>}
          </div>
          <p className="text-[0.68rem] leading-relaxed text-silver">{r.disclaimer} It is separate from your compatibility score and never ends an introduction.</p>
        </div>
      )}
    </div>
  )
}
