import { AncestorCheckPanel } from './AncestorCheck'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { BadgeCheck, Bookmark, Camera, Check, ClipboardList, Eye, Heart, HeartHandshake, Inbox, Lock, MessageCircle, Search, Send, Settings2, ShieldCheck, SlidersHorizontal, Undo2, UserRound, Users, X } from 'lucide-react'
import { answeredShare } from '@/lib/compatibility'
import { DISTRICTS } from '@/data/districts'
import { COUNTRIES, MARITAL, initials } from '@/data/matrimony'
import { matrimonyService, type Filters, type InterestRow, type Introduction, type MatchCard, type MyMatrimonyProfile } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { relative } from '@/lib/colombo'
import { cn } from '@/lib/asset'
import { GuestGate } from '@/components/GuestGate'
import { Page } from '@/components/layout/PageHeader'
import { Songket } from '@/components/brand/Songket'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Select } from '@/components/ui/FormBits'
import { Avatar, Card, Chip, EmptyState, ErrorState, Eyebrow, Skeleton, Toggle } from '@/components/ui/primitives'
import { Sheet } from '@/components/ui/Sheet'
import { useToast } from '@/components/ui/Toast'
import { CompatBadge, ConfirmSheet, DISCLAIMER, PrivacyNote, ProfileCard, Suspended, TrustBadges } from './shared'
import { ReviewStatusCard, isVerified, reviewStep } from './Review'

type Tab = 'discover' | 'received' | 'sent' | 'saved' | 'introductions'
const TABS: [Tab, string][] = [
  ['discover', 'Suggestions'],
  ['received', 'Received'],
  ['sent', 'Sent'],
  ['saved', 'Saved'],
  ['introductions', 'Introductions'],
]

export function Matches() {
  return (
    <GuestGate title="Matrimony" body="Respectful, marriage-oriented introductions for consenting Sri Lankan Malay adults. Sign in to learn more.">
      <MatchesInner />
    </GuestGate>
  )
}

function MatchesInner() {
  const { profile, loading, error, reload } = useMyMatrimony()
  if (loading)
    return (
      <Page className="space-y-4 pt-12">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64 rounded-card" />
      </Page>
    )
  if (error)
    return (
      <Page className="pt-12">
        <ErrorState message={error.message} onRetry={reload} />
      </Page>
    )
  return profile ? <Hub profile={profile} reload={reload} /> : <Intro />
}

/** Shown to members who have not opted in. No profiles are displayed here. */
function Intro() {
  return (
    <div className="pt-safe">
      <section className="relative overflow-hidden border-b border-gunmetal">
        <Songket opacity={0.06} className="[mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
        <div className="absolute -right-24 -top-24 size-80 rounded-full bg-gold/10 blur-3xl" />
        <Page className="relative py-14 lg:py-20">
          <Eyebrow>Matrimony</Eyebrow>
          <h1 className="mt-4 max-w-xl font-brand text-[2.1rem] leading-tight tracking-wide lg:text-[2.6rem]">Marriage-minded introductions, with dignity.</h1>
          <p className="mt-5 max-w-lg text-[0.95rem] leading-relaxed text-silver">
            A private, respectful space for consenting Sri Lankan Malay adults — in Sri Lanka and overseas — who are seeking marriage. Optional, separate from your community profile, and guided by your values and your family.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/matches/setup">
              <Button size="lg">Get started</Button>
            </Link>
            <Link to="/matches/safety">
              <Button size="lg" variant="outline">
                How we keep you safe
              </Button>
            </Link>
          </div>
          <p className="mt-4 text-[0.7rem] text-silver">For adults aged 18 and above. Nothing is shared until you explicitly opt in.</p>
        </Page>
      </section>
      <Page className="flex flex-col gap-10 py-10 pb-16">
        <RepInvitationsBanner />
        <div className="grid gap-4 sm:grid-cols-2">
          {[
            [<Lock key="l" className="size-5" />, 'Private by default', 'Hidden until you choose to appear. Your date of birth, contact details and unshared answers are never shown.'],
            [<HeartHandshake key="h" className="size-5" />, 'Mutual consent', 'Conversations open only after you both accept an introduction. Either of you can end it at any time.'],
            [<Camera key="c" className="size-5" />, 'Photographs on your terms', 'Photographs stay private until you have both accepted and you choose to share them with that person.'],
            [<Users key="u" className="size-5" />, 'Family welcome', 'Optionally invite a parent or guardian with a Kita account to support your search — with only the access you choose.'],
          ].map(([icon, title, body]) => (
            <Card key={title as string} className="p-5">
              <span className="grid size-10 place-items-center rounded-full border hairline-gold text-gold">{icon}</span>
              <p className="mt-4 font-display font-semibold">{title}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-silver">{body}</p>
            </Card>
          ))}
        </div>
        <section>
          <h2 className="mb-4 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">How it works</h2>
          <ol className="grid gap-3 sm:grid-cols-2">
            {[
              ['Opt in and confirm you are 18+', 'Explicit consent, with your date of birth checked on our servers.'],
              ['Create your private profile', 'Basics, a compatibility questionnaire and the partner you are looking for — every sensitive question is optional.'],
              ['Receive thoughtful suggestions', 'Only mutually eligible members, ranked by a transparent weighted compatibility formula.'],
              ['Express interest respectfully', 'If they accept, a private conversation opens. Photographs are shared only if each of you chooses.'],
            ].map(([t, b], i) => (
              <li key={t} className="rounded-card border border-gunmetal bg-carbon p-4">
                <span className="grid size-7 place-items-center rounded-full border hairline-gold font-display text-xs font-semibold text-gold">{i + 1}</span>
                <p className="mt-3 text-sm font-medium text-pearl">{t}</p>
                <p className="mt-1 text-xs leading-relaxed text-silver">{b}</p>
              </li>
            ))}
          </ol>
        </section>
        <p className="mx-auto max-w-lg text-center text-[0.7rem] leading-relaxed text-silver">{DISCLAIMER}</p>
      </Page>
    </div>
  )
}

function RepInvitationsBanner() {
  const { data } = useAsync(() => matrimonyService.repInvitations().catch(() => []), [])
  const pending = (data ?? []).filter((i) => i.status === 'pending').length
  const accepted = (data ?? []).filter((i) => i.status === 'accepted').length
  if (!pending && !accepted) return null
  return (
    <Link to="/matches/family" className="block">
      <Card gold className="flex items-center gap-4 p-5">
        <Users className="size-5 shrink-0 text-gold" />
        <p className="flex-1 text-sm">{pending ? `You have ${pending} family representative invitation${pending > 1 ? 's' : ''} awaiting your response.` : `You support ${accepted} member${accepted > 1 ? 's' : ''} as a family representative.`}</p>
        <span className="text-xs text-gold">Open</span>
      </Card>
    </Link>
  )
}

function Hub({ profile, reload }: { profile: MyMatrimonyProfile; reload: () => void }) {
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find(([t]) => t === params.get('tab'))?.[0] ?? 'discover') as Tab
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<void>, msg: string) => {
    setBusy(true)
    try {
      await fn()
      toast(msg)
      reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const step = reviewStep(profile)
  // Tabs (history, interests, introductions) are available once an application exists; suggestions need full eligibility.
  const draft = !profile.consent_at || (profile.review_status === 'draft' && profile.status === 'draft')

  return (
    <div className="pt-safe">
      <Page className="pt-8 lg:pt-12">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Eyebrow>Matrimony</Eyebrow>
            <h1 className="mt-2 font-brand text-[1.85rem] tracking-wide">Introductions</h1>
          </div>
          <Link to="/matches/settings" aria-label="Matrimony privacy & settings" className="mt-1 grid size-10 place-items-center rounded-full border border-gunmetal text-silver hover:text-gold">
            <Settings2 className="size-4" />
          </Link>
        </div>

        <div className="mt-6 flex flex-col gap-3">
          <RepInvitationsBanner />
          {profile.suspended_at ? (
            <Suspended reason={profile.suspension_reason} />
          ) : step !== 'live' ? (
            <ReviewStatusCard profile={profile} onChanged={reload} />
          ) : profile.review_status !== 'approved' ? (
            <Card className="p-5">
              <p className="text-sm font-medium">Your recent changes are being reviewed</p>
              <p className="mt-1 text-sm text-silver">Suggestions and new interests are paused until a moderator approves your updated profile. Existing introductions and conversations continue.</p>
            </Card>
          ) : profile.status === 'paused' ? (
            <Card className="flex flex-wrap items-center gap-4 p-5">
              <p className="flex-1 text-sm text-silver">Your profile is paused. You are hidden from suggestions and cannot send new interests; existing introductions continue.</p>
              <Button size="sm" loading={busy} onClick={() => run(matrimonyService.resume, 'Welcome back — your profile is active')}>
                Resume
              </Button>
            </Card>
          ) : !profile.is_visible ? (
            <Card className="flex flex-wrap items-center gap-4 p-5">
              <p className="flex-1 text-sm text-silver">Your profile is active but hidden. Appear in introductions to see suggestions and let eligible members find you.</p>
              <Button size="sm" loading={busy} onClick={() => run(() => matrimonyService.setVisibility(true), 'You now appear in introductions')}>
                Appear in introductions
              </Button>
            </Card>
          ) : (
            <PrivacyNote>Your matrimonial profile is private and separate from your community profile. Photographs remain hidden until mutual acceptance and your permission.</PrivacyNote>
          )}
        </div>

        {!draft && (
          <>
            <div className="no-scrollbar mt-6 flex w-full min-w-0 max-w-full gap-2 overflow-x-auto overscroll-x-contain" role="tablist">
              {TABS.map(([t, l]) => (
                <Chip key={t} active={t === tab} onClick={() => setParams(t === 'discover' ? {} : { tab: t }, { replace: true })}>
                  {l}
                </Chip>
              ))}
            </div>
            <div className="mt-6">
              {tab === 'discover' && <Discover profile={profile} />}
              {tab === 'received' && <Interests box="received" />}
              {tab === 'sent' && <Interests box="sent" />}
              {tab === 'saved' && <Saved />}
              {tab === 'introductions' && <Introductions />}
            </div>
          </>
        )}

        <Manage profile={profile} />
      </Page>
    </div>
  )
}

const completion = (p: MyMatrimonyProfile) => {
  const parts = [!!p.consent_at, !!(p.gender && p.country && p.marital_status), !!(p.preferences.gender && p.preferences.age_min), answeredShare(p.answers) >= 30, !!p.about, isVerified(p), p.review_status === 'approved']
  return Math.round((parts.filter(Boolean).length / parts.length) * 100)
}

function Manage({ profile }: { profile: MyMatrimonyProfile }) {
  const items: [string, string, ReactNode, string?][] = [
    ['My matrimonial profile', '/matches/profile', <UserRound key="a" className="size-4" />, `${completion(profile)}% complete`],
    ['Preview my profile', '/matches/preview', <Eye key="b" className="size-4" />],
    ['Compatibility questionnaire', '/matches/questionnaire', <ClipboardList key="c" className="size-4" />, `${answeredShare(profile.answers)}% answered`],
    ['Partner preferences', '/matches/preferences', <SlidersHorizontal key="d" className="size-4" />],
    ['Private photographs', '/matches/photos', <Camera key="e" className="size-4" />],
    ['Identity & age verification', '/matches/verification', <BadgeCheck key="f" className="size-4" />, isVerified(profile) ? 'Verified' : profile.identity_status === 'pending' ? 'Requested' : 'Not verified'],
    ['Privacy & settings', '/matches/settings', <Lock key="g" className="size-4" />, profile.is_visible && profile.status === 'active' ? 'Visible' : 'Hidden'],
    ['Family involvement', '/matches/family', <Users key="h" className="size-4" />],
    ['Safety & reporting', '/matches/safety', <ShieldCheck key="i" className="size-4" />],
  ]
  return (
    <section className="mb-12 mt-12">
      <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Your matrimonial space</h2>
      <Card className="grid divide-y divide-gunmetal sm:grid-cols-2 sm:divide-y-0">
        {items.map(([l, to, icon, value]) => (
          <Link key={to} to={to} className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-pearl/[0.02] sm:border-b sm:border-gunmetal sm:odd:border-r">
            <span className="text-gold">{icon}</span>
            <span className="flex-1 text-[0.9rem]">{l}</span>
            {value && <span className="text-[0.7rem] text-silver">{value}</span>}
          </Link>
        ))}
      </Card>
    </section>
  )
}

// ------------------------------------------------------------------ discover
const PAGE = 12
function Discover({ profile }: { profile: MyMatrimonyProfile }) {
  const [filters, setFilters] = useState<Filters>({})
  const [draft, setDraft] = useState<Filters>({})
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<MatchCard[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'more'>('loading')
  const [error, setError] = useState<string>()
  const [done, setDone] = useState(false)
  const request=useRef(0)
  const blocked = !!profile.suspended_at || profile.status !== 'active' || !profile.is_visible || profile.review_status !== 'approved' || !isVerified(profile)

  const load = useCallback(
    async (offset: number) => {
      const ticket=++request.current
      setError(undefined)
      setState(offset ? 'more' : 'loading')
      try {
        const page = await matrimonyService.discover(filters, PAGE, offset)
        if(ticket!==request.current)return
        setItems((cur) => (offset ? [...cur, ...page] : page))
        setDone(page.length < PAGE || offset + page.length >= 240)
        setState('ready')
      } catch (e) {
        if(ticket!==request.current)return
        setError((e as Error).message)
        setState('error')
      }
    },
    [filters],
  )
  useEffect(() => {
    if (!blocked) void load(0)
    return ()=>{request.current++}
  }, [load, blocked, profile.public_id, profile.preferences])

  if (blocked)
    return (
      <EmptyState
        icon={<Heart className="size-5" strokeWidth={1.5} />}
        title={profile.review_status !== 'approved' ? 'Suggestions open after approval' : !isVerified(profile) ? 'Suggestions open after verification' : 'Suggestions are paused'}
        body={
          profile.review_status !== 'approved'
            ? 'Every matrimonial profile is reviewed by a Kita moderator before it can see or appear in suggestions.'
            : !isVerified(profile)
              ? 'An authorised Kita reviewer must verify your identity and age before you can take part.'
              : 'Suggestions appear while your profile is active and visible in introductions.'
        }
      />
    )
  const active = Object.values(filters).filter((v) => v !== undefined && v !== '' && v !== false).length

  return (
    <div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setFilters((f) => ({ ...f, q: draft.q?.trim() || undefined }))
        }}
      >
        <div className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-pill border border-gunmetal bg-graphite px-4 focus-within:border-gold/50">
          <Search className="size-4 text-silver" />
          <input value={draft.q ?? ''} onChange={(e) => setDraft((d) => ({ ...d, q: e.target.value }))} placeholder="Search occupation or interests" aria-label="Search" className="h-full flex-1 bg-transparent text-sm outline-none placeholder:text-silver/70" />
        </div>
        <button type="button" onClick={() => { setDraft(filters); setOpen(true) }} className={cn('flex h-12 items-center gap-2 rounded-pill border px-4 text-sm', active ? 'border-gold/60 text-gold' : 'border-gunmetal text-silver hover:text-pearl')}>
          <SlidersHorizontal className="size-4" /> Filters{active ? ` · ${active}` : ''}
        </button>
      </form>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="flex-1 text-xs text-silver">Showing only mutually eligible members. Questionnaire answers rank eligible suggestions.</p><Button size="sm" variant="outline" disabled={state==='loading'||state==='more'} onClick={()=>void load(0)}>Refresh</Button></div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {state === 'loading' && [0, 1, 2].map((i) => <Skeleton key={i} className="h-80 rounded-card" />)}
        {state === 'error' && (
          <div className="sm:col-span-2 lg:col-span-3">
            <ErrorState message={error} onRetry={() => void load(0)} />
          </div>
        )}
        {state !== 'loading' && state !== 'error' && items.length === 0 && (
          <div className="sm:col-span-2 lg:col-span-3">
            <EmptyState
              icon={<Heart className="size-5" strokeWidth={1.5} />}
              title={active ? 'No members match these filters' : 'No compatible members yet'}
              body={active ? 'Try widening your filters.' : 'Both profiles must be approved, identity and age verified, active and visible. Check reciprocal partner gender and essential preferences. Previously sent or received interests are in their own tabs. Refresh after another member activates.'}
              action={
                <Link to={active ? '#' : '/matches/preferences'} onClick={(e) => { if (active) { e.preventDefault(); setFilters({}); setDraft({}) } }}>
                  <Button variant="outline" size="sm">
                    {active ? 'Clear filters' : 'Review preferences'}
                  </Button>
                </Link>
              }
            />
          </div>
        )}
        {items.map((c, i) => (
          <div key={c.public_id} className="animate-fade-up" style={{ animationDelay: `${Math.min(i, 6) * 70}ms` }}>
            <ProfileCard card={c} />
          </div>
        ))}
      </div>
      {items.length > 0 && !done && (
        <div className="mt-6 flex justify-center">
          <Button variant="outline" loading={state === 'more'} onClick={() => void load(items.length)}>
            Show more
          </Button>
        </div>
      )}
      <p className="mx-auto mt-10 max-w-md text-center text-[0.7rem] leading-relaxed text-silver">{DISCLAIMER}</p>

      <Sheet open={open} onClose={() => setOpen(false)} title="Filters">
        <div className="flex flex-col gap-5">
          <Select label="Country" value={draft.country ?? ''} onChange={(v) => setDraft((d) => ({ ...d, country: v || undefined, district: v === 'Sri Lanka' ? d.district : undefined }))} options={COUNTRIES} placeholder="Any country" />
          {draft.country === 'Sri Lanka' && <Select label="District" value={draft.district ?? ''} onChange={(v) => setDraft((d) => ({ ...d, district: v || undefined }))} options={[...DISTRICTS]} placeholder="Any district" />}
          <Select label="Marital status" value={draft.marital ?? ''} onChange={(v) => setDraft((d) => ({ ...d, marital: v || undefined }))} options={Object.keys(MARITAL)} labels={MARITAL} placeholder="Any" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Age from" type="number" inputMode="numeric" value={draft.age_min ?? ''} onChange={(e) => setDraft((d) => ({ ...d, age_min: e.target.value ? Number(e.target.value) : undefined }))} />
            <Field label="Age to" type="number" inputMode="numeric" value={draft.age_max ?? ''} onChange={(e) => setDraft((d) => ({ ...d, age_max: e.target.value ? Number(e.target.value) : undefined }))} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-silver">Identity-verified members only</span>
            <Toggle label="Verified only" checked={!!draft.verified_only} onChange={(v) => setDraft((d) => ({ ...d, verified_only: v || undefined }))} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => { setDraft({}); setFilters({}); setOpen(false) }}>
              Clear
            </Button>
            <Button onClick={() => { setFilters({ ...draft, q: draft.q?.trim() || undefined }); setOpen(false) }}>Apply</Button>
          </div>
        </div>
      </Sheet>
    </div>
  )
}

// ------------------------------------------------------------------ interests
const STATUS_LABEL: Record<string, string> = { pending: 'Awaiting response', accepted: 'Accepted', declined: 'Declined', withdrawn: 'Withdrawn', ended: 'Introduction ended' }

function Interests({ box }: { box: 'received' | 'sent' }) {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.interests(box), [box])
  const [accept, setAccept] = useState<InterestRow | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const act = async (id: string, fn: () => Promise<unknown>, msg: string) => {
    setBusy(id)
    try {
      await fn()
      toast(msg)
      reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  if (loading) return <Skeleton className="h-40 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  const pending = (data ?? []).filter((i) => i.status === 'pending')
  const history = (data ?? []).filter((i) => i.status !== 'pending')
  if (!data?.length)
    return (
      <EmptyState
        icon={box === 'received' ? <Inbox className="size-5" strokeWidth={1.5} /> : <Send className="size-5" strokeWidth={1.5} />}
        title={box === 'received' ? 'No interests received yet' : 'No interests sent yet'}
        body={box === 'received' ? 'When an eligible member expresses interest in you, it will appear here for you to accept or decline privately.' : 'Open a suggested profile and choose “Express interest” when you would like to be introduced.'}
      />
    )
  const row = (i: InterestRow) => (
    <Card key={i.id} className="flex flex-wrap items-center gap-4 p-4">
      {i.profile ? (
        <Link to={`/matches/p/${i.profile.public_id}`} className="flex min-w-0 flex-1 items-center gap-4">
          <Avatar initials={initials(i.profile.first_name)} size={48} gold />
          <div className="min-w-0">
            <p className="truncate text-[0.92rem] font-medium">
              {i.profile.first_name}, {i.profile.age}
            </p>
            <p className="text-xs text-silver">
              {STATUS_LABEL[i.status]} · {relative(i.responded_at ?? i.created_at)}
            </p>
          </div>
          <span className="ml-auto hidden sm:block">
            <CompatBadge c={i.profile.compatibility} size={46} />
          </span>
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Avatar initials="·" size={48} />
          <div>
            <p className="text-[0.92rem] text-silver">No longer available</p>
            <p className="text-xs text-silver">
              {STATUS_LABEL[i.status]} · {relative(i.responded_at ?? i.created_at)}
            </p>
          </div>
        </div>
      )}
      {box === 'received' && i.status === 'pending' && i.profile && (
        <div className="flex gap-2">
          <button onClick={() => act(i.id, () => matrimonyService.respond(i.id, false), 'Declined privately')} disabled={busy === i.id} aria-label={`Decline ${i.profile.first_name}`} className="grid size-11 place-items-center rounded-full border border-gunmetal text-silver hover:text-pearl">
            <X className="size-4" />
          </button>
          <button onClick={() => setAccept(i)} aria-label={`Accept ${i.profile.first_name}`} className="grid size-11 place-items-center rounded-full bg-gold text-on-gold">
            <Check className="size-4" />
          </button>
        </div>
      )}
      {box === 'sent' && i.status === 'pending' && (
        <Button size="sm" variant="ghost" className="border border-gunmetal" icon={<Undo2 className="size-3.5" />} loading={busy === i.id} onClick={() => act(i.id, () => matrimonyService.withdrawInterest(i.id), 'Interest withdrawn')}>
          Withdraw
        </Button>
      )}
      {i.status === 'accepted' && i.introduction_id && (
        <Link to="/matches?tab=introductions">
          <Button size="sm" variant="outline" icon={<MessageCircle className="size-3.5" />}>
            Introduction
          </Button>
        </Link>
      )}
    </Card>
  )
  return (
    <div className="flex flex-col gap-6">
      {pending.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">{box === 'received' ? 'Awaiting your response' : 'Awaiting their response'}</h2>
          {pending.map(row)}
        </section>
      )}
      {history.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">History</h2>
          {history.map(row)}
        </section>
      )}
      <ConfirmSheet
        open={!!accept}
        onClose={() => setAccept(null)}
        title={accept?.profile ? `Accept ${accept.profile.first_name}’s interest` : 'Accept interest'}
        confirm="Accept introduction"
        body="Accepting confirms mutual consent and opens a private conversation between you. Your photographs remain private until you choose to share them. Either of you can end the introduction at any time."
        onConfirm={async () => {
          await matrimonyService.respond(accept!.id, true)
          toast('Introduction accepted — you can now message each other')
          reload()
        }}
      />
    </div>
  )
}

// ------------------------------------------------------------------ saved
function Saved() {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.saved(), [])
  const hidden = useAsync(() => matrimonyService.dismissed(), [])
  if (loading) return <Skeleton className="h-60 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  return (
    <div className="flex flex-col gap-8">
      {data?.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((c) => (
            <ProfileCard key={c.public_id} card={c} onChanged={reload} />
          ))}
        </div>
      ) : (
        <EmptyState icon={<Bookmark className="size-5" strokeWidth={1.5} />} title="No saved profiles" body="Save profiles you would like to revisit or discuss with family. Saved profiles are kept securely in your account across devices." />
      )}
      {(hidden.data?.length ?? 0) > 0 && (
        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Hidden from suggestions</h2>
          <Card className="divide-y divide-gunmetal">
            {hidden.data!.map((h) => (
              <div key={h.public_id} className="flex items-center gap-3 px-4 py-3">
                <p className="flex-1 text-sm">
                  {h.first_name}, {h.age}
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  className="border border-gunmetal"
                  onClick={async () => {
                    try {
                      await matrimonyService.setDismissed(h.public_id, false)
                      toast('Restored to suggestions')
                      hidden.reload()
                    } catch (e) {
                      toast((e as Error).message)
                    }
                  }}
                >
                  Restore
                </Button>
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ introductions
function Introductions() {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.introductions(), [])
  const [ending, setEnding] = useState<Introduction | null>(null)
  if (loading) return <Skeleton className="h-40 rounded-card" />
  if (error) return <ErrorState message={error.message} onRetry={reload} />
  if (!data?.length)
    return <EmptyState icon={<HeartHandshake className="size-5" strokeWidth={1.5} />} title="No introductions yet" body="When you and another member both accept, your introduction appears here with a private conversation." />
  const share = async (x: Introduction, v: boolean) => {
    try {
      await matrimonyService.sharePhotos(x.id, v)
      toast(v ? `Your photographs are now visible to ${x.profile.first_name}` : 'Photograph access revoked')
      reload()
    } catch (e) {
      toast((e as Error).message)
    }
  }
  return (
    <div className="flex flex-col gap-4">
      {data.map((x) => (
        <Card key={x.id} gold={x.status === 'active'} className="p-5">
          <div className="flex items-start gap-4">
            <Avatar initials={initials(x.profile.first_name)} size={52} gold={x.status === 'active'} />
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg font-semibold">
                {x.profile.first_name}, {x.profile.age}
              </p>
              <p className="text-xs text-silver">{x.status === 'active' ? `Introduced ${relative(x.created_at)}` : `Ended ${relative(x.ended_at ?? x.created_at)}${x.ended_by_me ? ' by you' : ''}`}</p>
              <TrustBadges p={x.profile} className="mt-2" />
            </div>
            {x.unread > 0 && <span className="grid size-6 place-items-center rounded-full bg-gold text-[0.65rem] font-semibold text-on-gold">{x.unread}</span>}
          </div>
          {x.status === 'active' && (
            <>
              <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-gunmetal px-4 py-3">
                <div>
                  <p className="text-sm">Share my photographs with {x.profile.first_name}</p>
                  <p className="text-[0.7rem] text-silver">{x.they_share_photos ? `${x.profile.first_name} has shared their photographs with you.` : `${x.profile.first_name} has not shared photographs.`} You can revoke at any time.</p>
                </div>
                <Toggle label="Share photographs" checked={x.i_share_photos} onChange={(v) => void share(x, v)} />
              </div>
              <AncestorCheckPanel introId={x.id} name={x.profile.first_name} />
            </>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {x.conversation_id && (
              <Link to={`/messages/${x.conversation_id}`}>
                <Button size="sm" icon={<MessageCircle className="size-3.5" />}>
                  {x.status === 'active' ? 'Message' : 'View conversation'}
                </Button>
              </Link>
            )}
            <Link to={`/matches/p/${x.profile.public_id}`}>
              <Button size="sm" variant="outline">
                Profile
              </Button>
            </Link>
            {x.status === 'active' && (
              <Button size="sm" variant="ghost" className="border border-gunmetal" onClick={() => setEnding(x)}>
                End introduction
              </Button>
            )}
          </div>
        </Card>
      ))}
      <ConfirmSheet
        open={!!ending}
        onClose={() => setEnding(null)}
        title="End introduction"
        tone="danger"
        confirm="End introduction"
        body={`${ending?.profile.first_name ?? 'The other member'} will be told that an introduction has ended, without a reason. Messaging stops and photograph access is revoked for both of you. You don’t need their permission.`}
        onConfirm={async () => {
          await matrimonyService.endIntroduction(ending!.id)
          toast('Introduction ended')
          reload()
        }}
      />
    </div>
  )
}
