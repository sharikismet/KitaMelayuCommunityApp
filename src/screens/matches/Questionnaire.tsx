import { useEffect, useRef, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { QUESTIONS, SCALE_LABELS, SECTIONS, answeredShare, sectionProgress, type AnswerValue, type Answers, type Question } from '@/lib/compatibility'
import { matrimonyService } from '@/services/matrimony'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'
import { NeedsProfile } from './Gate'
import { OptionPill, PrivacyNote, Steps } from './shared'

/**
 * Multi-step compatibility questionnaire. Every change is saved automatically to Supabase;
 * every question is optional and tapping a selected option again clears it.
 */
export function QuestionnaireForm({ initial, onDone, doneLabel = 'Done' }: { initial: Answers; onDone?: () => void; doneLabel?: string }) {
  const toast = useToast()
  const [answers, setAnswers] = useState<Answers>(initial)
  const [section, setSection] = useState(0)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const pending = useRef<Record<string, AnswerValue | null>>({})
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const top = useRef<HTMLDivElement>(null)

  const flush = async () => {
    const batch = pending.current
    if (!Object.keys(batch).length) return
    pending.current = {}
    setState('saving')
    try {
      await matrimonyService.saveAnswers(batch)
      setState(Object.keys(pending.current).length ? 'saving' : 'saved')
    } catch (e) {
      pending.current = { ...batch, ...pending.current }
      setState('error')
      toast((e as Error).message)
    }
  }
  useEffect(() => () => {
    clearTimeout(timer.current)
    void flush()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (q: Question, v: AnswerValue | null) => {
    setAnswers((a) => {
      const next = { ...a }
      if (v === null || (Array.isArray(v) && !v.length)) delete next[q.key]
      else next[q.key] = v
      return next
    })
    pending.current[q.key] = v === null || (Array.isArray(v) && !v.length) ? null : v
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 700)
  }

  const go = async (i: number) => {
    clearTimeout(timer.current)
    await flush()
    setSection(i)
    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const s = SECTIONS[section]
  const qs = QUESTIONS.filter((q) => q.section === s.key)

  return (
    <div ref={top} className="scroll-mt-24">
      <div className="mb-5 flex items-center justify-between gap-3">
        <p className="text-xs text-silver">{answeredShare(answers)}% of the questionnaire answered</p>
        <span className="flex items-center gap-1.5 text-[0.7rem] text-silver" aria-live="polite">
          {state === 'saving' && (
            <>
              <Loader2 className="size-3 animate-spin" /> Saving
            </>
          )}
          {state === 'saved' && (
            <>
              <Check className="size-3 text-gold" /> Saved
            </>
          )}
          {state === 'error' && <span className="text-red-300">Not saved — will retry</span>}
        </span>
      </div>
      <Steps
        steps={SECTIONS.map((x) => x.title)}
        current={section}
        done={SECTIONS.map((x) => {
          const p = sectionProgress(answers, x.key)
          return p.done === p.total
        })}
        onPick={(i) => void go(i)}
      />
      <div className="mt-8">
        <h2 className="font-display text-xl font-semibold">{s.title}</h2>
        <p className="mt-1 text-sm text-silver">{s.intro}</p>
        {s.key === 'faith' && (
          <div className="mt-4">
            <PrivacyNote>These questions are voluntary. Skipping them never affects your eligibility, and your answers are never shown to others unless you choose to share this section.</PrivacyNote>
          </div>
        )}
        <div className="mt-6 flex flex-col gap-7">
          {qs.map((q) => (
            <QuestionField key={q.key} q={q} value={answers[q.key]} onChange={(v) => set(q, v)} />
          ))}
        </div>
      </div>
      <div className="mt-10 flex gap-3">
        {section > 0 && (
          <Button variant="outline" onClick={() => void go(section - 1)}>
            Back
          </Button>
        )}
        {section < SECTIONS.length - 1 ? (
          <Button className="flex-1" onClick={() => void go(section + 1)}>
            Continue
          </Button>
        ) : (
          <Button
            className="flex-1"
            onClick={async () => {
              clearTimeout(timer.current)
              await flush()
              onDone?.()
            }}
          >
            {doneLabel}
          </Button>
        )}
      </div>
    </div>
  )
}

function QuestionField({ q, value, onChange }: { q: Question; value: AnswerValue | undefined; onChange: (v: AnswerValue | null) => void }) {
  return (
    <fieldset>
      <legend className="mb-3 text-[0.92rem] text-pearl">{q.prompt}</legend>
      {q.kind === 'scale' ? (
        <div className="grid grid-cols-5 gap-1.5">
          {SCALE_LABELS.map((l, i) => (
            <button
              key={l}
              type="button"
              aria-pressed={value === i + 1}
              onClick={() => onChange(value === i + 1 ? null : i + 1)}
              className={cn('flex min-h-14 flex-col items-center justify-center rounded-2xl border px-1 text-center text-[0.62rem] leading-tight transition-colors', value === i + 1 ? 'border-gold/70 bg-gold/10 text-gold' : 'border-gunmetal text-silver hover:text-pearl')}
            >
              <span className="font-display text-sm font-semibold">{i + 1}</span>
              {l}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {q.options.map(([v, l]) => {
            const multi = q.kind === 'multi'
            const sel = multi ? ((value as string[] | undefined) ?? []).includes(v) : value === v
            return (
              <OptionPill
                key={v}
                active={sel}
                onClick={() => {
                  if (!multi) return onChange(sel ? null : v)
                  const cur = (value as string[] | undefined) ?? []
                  onChange(sel ? cur.filter((x) => x !== v) : [...cur, v])
                }}
              >
                {l}
              </OptionPill>
            )
          })}
        </div>
      )}
    </fieldset>
  )
}

export function QuestionnairePage() {
  return (
    <GuestGate title="Kita Matrimony" body="Sign in to answer the compatibility questionnaire.">
      <Inner />
    </GuestGate>
  )
}
function Inner() {
  const { profile, loading, error, reload } = useMyMatrimony()
  return (
    <>
      <PageHeader title="Compatibility questionnaire" />
      <Page className="py-8 pb-16">
        <div className="mb-6">
          <PrivacyNote>Your answers stay private. They are compared on the server with answers other members chose to give; members only see explanations such as “similar views on family involvement”.</PrivacyNote>
        </div>
        {loading && <Skeleton className="h-96 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {!loading && !error && !profile && <NeedsProfile />}
        {profile && <QuestionnaireForm initial={profile.answers} onDone={() => history.back()} doneLabel="Save and close" />}
      </Page>
    </>
  )
}
