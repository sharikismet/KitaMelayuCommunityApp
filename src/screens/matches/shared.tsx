import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { BadgeCheck, Bookmark, EyeOff, GraduationCap, Info, Lock, MailCheck, MapPin, Ruler, ShieldAlert, Users } from 'lucide-react'
import { CATEGORY_LABEL, MIN_COVERAGE, OPTION_LABEL, QUESTION_BY_KEY, type CompatibilityResult } from '@/lib/compatibility'
import { EDUCATION, LANGUAGES, MARITAL, initials, location } from '@/data/matrimony'
import { matrimonyService, type MatchCard, type ProfileSummary, type ReportKind } from '@/services/matrimony'
import { REPORT_KINDS } from '@/data/matrimony'
import { Songket } from '@/components/brand/Songket'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/Field'
import { Check } from '@/components/ui/FormBits'
import { CompatibilityRing } from '@/components/ui/CompatibilityRing'
import { Avatar, Card } from '@/components/ui/primitives'
import { Sheet } from '@/components/ui/Sheet'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'

export const DISCLAIMER =
  'Compatibility reflects overlap in the preferences and values you both chose to share, calculated with a transparent weighted formula. It is a starting point for conversation, not a prediction or guarantee of a successful marriage.'

/** Pill used for single and multiple choice answers (always type="button" so it never submits a form). */
export function OptionPill({ active, onClick, children, className }: { active: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'min-h-10 rounded-pill border px-4 py-2 text-left text-[0.8rem] leading-snug transition-all duration-300',
        active ? 'border-gold/70 bg-gold/10 text-gold' : 'border-gunmetal text-silver hover:border-gold/30 hover:text-pearl',
        className,
      )}
    >
      {children}
    </button>
  )
}

/** Distinguishes self-declared age, confirmed email and moderator-verified identity. */
export function TrustBadges({ p, className }: { p: ProfileSummary; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)}>
      {p.identity_verified ? (
        <Badge tone="gold" icon={<BadgeCheck className="size-3" />}>Identity verified</Badge>
      ) : (
        <Badge icon={<Info className="size-3" />}>Identity not verified</Badge>
      )}
      {p.age_verified ?? p.age_basis === 'verified' ? <Badge tone="gold">Age 18+ verified</Badge> : <Badge>Age self-declared</Badge>}
      {p.email_confirmed && <Badge icon={<MailCheck className="size-3" />}>Email confirmed</Badge>}
    </div>
  )
}

export function Badge({ children, icon, tone }: { children: ReactNode; icon?: ReactNode; tone?: 'gold' }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-pill border px-2.5 py-1 text-[0.6rem] font-medium uppercase tracking-[0.12em]', tone === 'gold' ? 'border-gold/50 text-gold' : 'border-gunmetal text-silver')}>
      {icon}
      {children}
    </span>
  )
}

/** Ring when a score is meaningful; an explicit "insufficient information" state otherwise. */
export function CompatBadge({ c, size = 58 }: { c: CompatibilityResult; size?: number }) {
  if (c.score === null)
    return (
      <div className="grid shrink-0 place-items-center rounded-full border border-dashed border-gunmetal text-center" style={{ width: size, height: size }} title="Not enough shared answers for a percentage">
        <span className="px-1 text-[0.5rem] uppercase leading-tight tracking-[0.1em] text-silver">
          Not enough
          <br />
          shared
        </span>
      </div>
    )
  return <CompatibilityRing score={c.score} size={size} />
}

export function Facts({ p }: { p: ProfileSummary }) {
  const rows: [ReactNode, string | null][] = [
    [<MapPin key="m" className="size-3.5" />, location(p)],
    [<GraduationCap key="g" className="size-3.5" />, [p.education && EDUCATION[p.education], p.occupation].filter(Boolean).join(' · ') || null],
    [<Users key="u" className="size-3.5" />, p.marital_status ? MARITAL[p.marital_status] : null],
    [<Ruler key="r" className="size-3.5" />, p.height_cm ? `${p.height_cm} cm` : null],
  ]
  return (
    <ul className="flex flex-col gap-1.5">
      {rows
        .filter(([, v]) => v)
        .map(([icon, v], i) => (
          <li key={i} className="flex items-center gap-2 text-[0.8rem] text-silver">
            <span className="text-gold/80">{icon}</span> {v}
          </li>
        ))}
      {p.languages.length > 0 && <li className="text-[0.75rem] text-silver">Speaks {p.languages.map((l) => LANGUAGES[l] ?? l).join(', ')}</li>}
    </ul>
  )
}

const label = (key: string) => QUESTION_BY_KEY[key]?.label ?? key

/** Human-readable explanation of a compatibility result. Never shows the other member's own answers. */
export function CompatDetails({ c, compact }: { c: CompatibilityResult & { explanations_limited?: boolean }; compact?: boolean }) {
  return (
    <div>
      <div className="flex items-center gap-5">
        <CompatBadge c={c} size={compact ? 64 : 88} />
        <div className="min-w-0">
          <p className="text-sm text-pearl">{c.score === null ? 'Not enough shared answers yet' : 'Compatibility'}</p>
          <p className="mt-1 text-xs leading-relaxed text-silver">
            Questionnaire coverage {c.coverage}%
            {c.score === null && ` — a percentage appears once you both share more answers (at least ${MIN_COVERAGE}% coverage, including marriage goals).`}
          </p>
        </div>
      </div>
      <div className="mt-6 flex flex-col gap-3.5">
        {c.categories.map((k) => (
          <div key={k.key}>
            <div className="mb-1.5 flex justify-between gap-3 text-xs">
              <span className="text-silver">{CATEGORY_LABEL[k.key]}</span>
              <span className="text-pearl">{k.score === null ? 'No shared answers' : `${k.score}% · ${k.shared} of ${k.total} shared`}</span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-gunmetal">
              <div className="h-full rounded-full bg-gradient-to-r from-gold to-platinum transition-all duration-1000 ease-lux" style={{ width: `${k.score ?? 0}%` }} />
            </div>
          </div>
        ))}
      </div>
      {!compact && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Explain title="Compatible goals" items={c.goals.map((k) => `Aligned on ${label(k)}`)} />
          <Explain title="Shared preferences" items={c.shared.map((k) => `Similar views on ${label(k)}`)} />
          <Explain title="Shared interests" items={c.interests.map((v) => OPTION_LABEL[v] ?? v)} />
          <Explain title="Important differences" items={c.differences.map((k) => `Different views on ${label(k)}`)} muted />
        </div>
      )}
      {!compact && c.explanations_limited && (
        <p className="mt-4 text-[0.72rem] leading-relaxed text-silver">To protect privacy, topic-level explanations cover only the questionnaire sections this member chose to share. Category scores include all answers you both gave.</p>
      )}
      <p className="mt-6 rounded-2xl border border-gunmetal bg-carbon p-4 text-[0.72rem] leading-relaxed text-silver">{DISCLAIMER}</p>
    </div>
  )
}

function Explain({ title, items, muted }: { title: string; items: string[]; muted?: boolean }) {
  if (!items.length) return null
  return (
    <div>
      <h4 className="mb-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">{title}</h4>
      <ul className="flex flex-col gap-1.5">
        {items.slice(0, 8).map((x) => (
          <li key={x} className={cn('flex items-start gap-2 text-[0.82rem]', muted ? 'text-silver' : 'text-pearl/85')}>
            <span className={cn('mt-1.5 size-1.5 shrink-0 rotate-45', muted ? 'border border-silver/60' : 'bg-gold')} /> {x}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A respectful profile card — opening the full profile is the primary action (no swiping). */
export function ProfileCard({ card, onChanged, footer }: { card: MatchCard; onChanged?: () => void; footer?: ReactNode }) {
  const toast = useToast()
  const [saved, setSaved] = useState(card.relationship.saved)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setSaved(card.relationship.saved)
  }, [card.relationship.saved])
  const toggle = async () => {
    setBusy(true)
    try {
      await matrimonyService.setSaved(card.public_id, !saved)
      setSaved(!saved)
      toast(saved ? 'Removed from saved profiles' : 'Saved — find it under Saved')
      onChanged?.()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="group flex h-full flex-col transition-colors duration-300 hover:border-gold/30">
      <Link to={`/matches/p/${card.public_id}`} className="block">
        <div className="relative flex h-36 items-center justify-center overflow-hidden border-b border-gunmetal bg-gradient-to-br from-graphite to-obsidian">
          <Songket opacity={0.05} />
          <Avatar initials={initials(card.first_name)} size={72} gold />
          <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-pill bg-black/50 px-3 py-1.5 text-[0.58rem] uppercase tracking-[0.14em] text-[#C8C8C8] backdrop-blur">
            <EyeOff className="size-3" /> Photos private
          </span>
          <div className="absolute right-4 top-4 rounded-full bg-carbon/80 p-1 backdrop-blur">
            <CompatBadge c={card.compatibility} size={56} />
          </div>
        </div>
        <div className="p-5 pb-3">
          <p className="font-display text-lg font-semibold">
            {card.first_name}, {card.age}
          </p>
          <div className="mt-2">
            <Facts p={card} />
          </div>
          {card.preference_fit.total > 0 && (
            <p className="mt-3 text-[0.72rem] text-gold">
              Meets {card.preference_fit.met} of {card.preference_fit.total} of your flexible preferences
            </p>
          )}
          {card.family_involved && (
            <p className="mt-2 flex items-center gap-1.5 text-[0.72rem] text-silver">
              <Users className="size-3.5 text-gold" /> Family involved in this search
            </p>
          )}
        </div>
      </Link>
      <div className="mt-auto flex items-center gap-2 px-5 pb-5">
        <button onClick={toggle} disabled={busy} aria-label={saved ? 'Remove from saved' : 'Save profile'} aria-pressed={saved} className={cn('grid size-11 shrink-0 place-items-center rounded-full border transition-colors active:scale-95', saved ? 'border-gold/60 text-gold' : 'border-gunmetal text-silver hover:text-pearl')}>
          <Bookmark className={cn('size-4', saved && 'fill-gold')} />
        </button>
        {footer ?? (
          <Link to={`/matches/p/${card.public_id}`} className="flex-1">
            <Button block variant="outline">
              View profile
            </Button>
          </Link>
        )}
      </div>
    </Card>
  )
}

export function PrivacyNote({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-gunmetal px-4 py-3.5">
      <span className="mt-0.5 shrink-0 text-gold">{icon ?? <Lock className="size-4" strokeWidth={1.6} />}</span>
      <p className="text-xs leading-relaxed text-silver">{children}</p>
    </div>
  )
}

export function Suspended({ reason }: { reason: string | null }) {
  return (
    <Card className="border-red-400/30 p-5">
      <p className="flex items-center gap-2 text-sm font-medium">
        <ShieldAlert className="size-4 text-red-300" /> Your matrimonial profile is suspended
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-silver">
        It is hidden from other members and you cannot send interests or messages. Your community account, organisations and events are not affected.
        {reason ? ` Moderator note: ${reason}` : ''}
      </p>
    </Card>
  )
}

/** Report a profile, impersonation, a safety concern or a specific message. Optionally block at the same time. */
export function ReportSheet({ open, onClose, pid, name, messageId, onDone }: { open: boolean; onClose: () => void; pid: string; name: string; messageId?: string; onDone?: () => void }) {
  const toast = useToast()
  const [kind, setKind] = useState<ReportKind>(messageId ? 'message' : 'profile')
  const [reason, setReason] = useState('')
  const [block, setBlock] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (open) {
      setKind(messageId ? 'message' : 'profile')
      setReason('')
      setBlock(false)
      setError(undefined)
    }
  }, [open, messageId])
  const submit = async () => {
    if (reason.trim().length < 5) return setError('Please describe the concern in a few words.')
    setBusy(true)
    try {
      await matrimonyService.report(pid, kind, reason.trim(), messageId, block)
      toast(block ? `Reported and blocked ${name}` : 'Report sent to Kita moderators')
      onClose()
      onDone?.()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={messageId ? 'Report message' : `Report ${name}`}>
      <div className="flex flex-col gap-5">
        <p className="text-sm leading-relaxed text-silver">
          {messageId
            ? 'Moderators will see this message and your description only — not the rest of your conversation.'
            : 'Moderators will see your description and a short summary of the profile. Your identity is not shown to the member.'}
        </p>
        {!messageId && (
          <div className="flex flex-col gap-2">
            {REPORT_KINDS.map(([k, l]) => (
              <OptionPill key={k} active={kind === k} onClick={() => setKind(k as ReportKind)}>
                {l}
              </OptionPill>
            ))}
          </div>
        )}
        <TextArea label="What happened?" value={reason} onChange={setReason} rows={4} />
        <Check checked={block} onChange={setBlock}>
          Also block {name}. This ends any introduction, revokes photograph access and prevents further contact.
        </Check>
        {error && <p className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button block variant="danger" loading={busy} onClick={submit}>
          Send report
        </Button>
      </div>
    </Sheet>
  )
}

export function ConfirmSheet({ open, onClose, title, body, confirm, tone, onConfirm, children }: { open: boolean; onClose: () => void; title: string; body: ReactNode; confirm: string; tone?: 'danger'; onConfirm: () => Promise<void>; children?: ReactNode }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    setError(undefined)
  }, [open])
  const go = async () => {
    setBusy(true)
    try {
      await onConfirm()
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
        <div className="text-sm leading-relaxed text-silver">{body}</div>
        {children}
        {error && <p className="text-sm text-red-300 light:text-red-700">{error}</p>}
        <Button block variant={tone === 'danger' ? 'danger' : 'primary'} loading={busy} onClick={go}>
          {confirm}
        </Button>
      </div>
    </Sheet>
  )
}

/** Horizontal step indicator for onboarding and the questionnaire. */
export function Steps({ steps, current, done, onPick }: { steps: string[]; current: number; done: boolean[]; onPick?: (i: number) => void }) {
  return (
    <ol className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-wrap lg:px-0" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s}>
          <button
            type="button"
            onClick={() => onPick?.(i)}
            aria-current={i === current ? 'step' : undefined}
            className={cn(
              'flex h-9 items-center gap-2 rounded-pill border pl-1.5 pr-3.5 text-[0.75rem] transition-colors',
              i === current ? 'border-gold/70 text-pearl' : 'border-gunmetal text-silver hover:text-pearl',
            )}
          >
            <span className={cn('grid size-6 place-items-center rounded-full text-[0.65rem] font-semibold', done[i] ? 'bg-gold text-on-gold' : i === current ? 'border border-gold/60 text-gold' : 'border border-gunmetal')}>{i + 1}</span>
            {s}
          </button>
        </li>
      ))}
    </ol>
  )
}

/** Signed photo URLs that are re-requested on every mount and expire within a minute. */
export function usePhotoUrls(paths: string[]) {
  const key = paths.join('|')
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    let alive = true
    setUrls({})
    if (!key) return
    matrimonyService.photoUrls(key.split('|')).then((u) => alive && setUrls(u)).catch(() => {})
    return () => {
      alive = false
    }
  }, [key])
  return urls
}
