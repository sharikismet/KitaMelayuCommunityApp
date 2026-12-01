import { useState } from 'react'
import { Link } from 'react-router'
import { HeartHandshake, Play } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Check } from '@/components/ui/FormBits'
import { Card, EmptyState, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { rootsService, type Comparison, type RelationResult } from '@/services/roots'
import { Note, RelationshipResultCard, RESULT_TITLE, RootsKeyed, useRun } from './shared'

export function HowRelatedPage() {
  return (
    <RootsKeyed>
      <HowRelated />
    </RootsKeyed>
  )
}

function HowRelated() {
  const q = useAsync(() => rootsService.comparisons(), [])
  const run = useRun()
  const [email, setEmail] = useState('')
  const [share, setShare] = useState(false)
  return (
    <>
      <PageHeader title="How are we related?" />
      <Page className="flex flex-col gap-6 py-6 pb-16">
        <Card gold className="flex flex-col gap-4 p-5">
          <p className="flex items-center gap-2 font-display text-lg font-semibold"><HeartHandshake className="size-5 text-gold" /> Compare with another member</p>
          <p className="text-sm leading-relaxed text-silver">Both of you must agree. Kita Roots then searches your own trees and the families connected to them for a recorded relationship between your linked records.</p>
          <Field label="Their email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} hint="For your privacy and theirs, we never confirm whether an address belongs to a member." />
          <Check checked={share} onChange={setShare}>Share the relationship path from my trees if they share theirs too</Check>
          <Button onClick={() => run(() => rootsService.requestComparison(email, share), 'If they are a member, they’ve been asked').then((ok) => { if (ok) { setEmail(''); q.reload() } })}>Send comparison request</Button>
        </Card>
        {q.loading && !q.data && <Skeleton className="h-32" />}
        {q.error && <ErrorState message={q.error.message} onRetry={q.reload} />}
        {q.data && !q.data.length && <EmptyState icon={<HeartHandshake className="size-5" strokeWidth={1.5} />} title="No comparisons yet" body="Comparison requests you send or receive appear here." />}
        {q.data?.map((c) => <ComparisonCard key={c.id} c={c} reload={q.reload} />)}
        <Note>Results describe relationships recorded by families. They never mean two people are unrelated simply because family trees don’t reach far enough. You can withdraw consent at any time.</Note>
      </Page>
    </>
  )
}

function ComparisonCard({ c, reload }: { c: Comparison; reload: () => void }) {
  const run = useRun()
  const [share, setShare] = useState(false)
  const [res, setRes] = useState<RelationResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const compute = async () => {
    setBusy(true)
    setError(undefined)
    try {
      setRes(await rootsService.comparisonResult(c.id))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="flex flex-col gap-4 p-5" data-testid="comparison">
      <div>
        <p className="font-medium">{c.other_name}</p>
        <p className="text-xs text-silver">
          {c.status === 'pending' ? (c.direction === 'incoming' ? 'Asked to compare family records with you' : 'Waiting for their consent') : c.status === 'accepted' ? 'Both of you consented' : 'Declined'}
        </p>
      </div>
      {c.status === 'pending' && c.direction === 'incoming' && (
        <>
          <Check checked={share} onChange={setShare}>Share the relationship path from my trees (if they share theirs too)</Check>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => run(() => rootsService.respondComparison(c.id, true, share), 'Consent given').then(reload)}>I consent</Button>
            <Button size="sm" variant="outline" onClick={() => run(() => rootsService.respondComparison(c.id, false, false), 'Declined').then(reload)}>Decline</Button>
          </div>
        </>
      )}
      {c.status === 'accepted' && (
        <>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Share my relationship path <span className="block text-[0.7rem] text-silver">{c.they_share_path ? 'They share theirs' : 'They have not shared theirs'} · paths appear only when both share</span></span>
            <Toggle label="Share my relationship path" checked={c.i_share_path} onChange={(v) => run(() => rootsService.setComparisonShare(c.id, v), 'Saved').then(() => { setRes(null); reload() })} />
          </label>
          <Button size="sm" icon={<Play className="size-3.5" />} loading={busy} onClick={compute} className="self-start">
            {res ? 'Run again' : 'Show how we are related'}
          </Button>
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
      {res && (res.status === 'link_required' ? (
        <Card className="p-4">
          <p className="text-sm font-medium">{RESULT_TITLE.link_required}</p>
          <p className="mt-1 text-sm text-silver">{res.explanation}</p>
          {res.you_linked === false && <Link to="/roots" className="mt-2 inline-block text-sm text-gold">Link your own record in a family tree</Link>}
        </Card>
      ) : (
        <RelationshipResultCard r={res} />
      ))}
      {(c.status === 'pending' || c.status === 'accepted') && (
        <button className="self-start text-xs text-silver hover:text-pearl" onClick={() => run(() => rootsService.revokeComparison(c.id), 'Consent withdrawn').then(reload)}>
          {c.status === 'pending' && c.direction === 'outgoing' ? 'Cancel request' : 'Withdraw consent'}
        </button>
      )}
    </Card>
  )
}
