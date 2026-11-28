import { useState } from 'react'
import { Check, EyeOff, Flag, Heart, Info, MapPin, Ban, ShieldCheck, Users, X, Bookmark, GraduationCap } from 'lucide-react'
import { api, type SuggestedMatch } from '@/services/api'
import { useAsync } from '@/hooks/useAsync'
import { matches as allMatches } from '@/data/demo'
import { CATEGORY_LABEL } from '@/lib/compatibility'
import { GuestGate } from '@/components/GuestGate'
import { Page } from '@/components/layout/PageHeader'
import { Songket } from '@/components/brand/Songket'
import { Button } from '@/components/ui/Button'
import { CompatibilityRing } from '@/components/ui/CompatibilityRing'
import { Avatar, Card, Chip, DemoBadge, EmptyState, ErrorState, Eyebrow, Skeleton, Verified } from '@/components/ui/primitives'
import { Sheet } from '@/components/ui/Sheet'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'

type Tab = 'suggested' | 'interests' | 'saved'

export function Matches() {
  return (
    <GuestGate title="Kita Matrimony" body="Marriage-minded introductions are available to verified members aged 18 and above.">
      <MatchesInner />
    </GuestGate>
  )
}

function MatchesInner() {
  const [tab, setTab] = useState<Tab>('suggested')
  const [saved, setSaved] = useState<string[]>([])
  const [sent, setSent] = useState<string[]>([])
  const [passed, setPassed] = useState<string[]>([])
  const [open, setOpen] = useState<SuggestedMatch | null>(null)
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(api.matrimony.suggestions)

  const toggleSave = (id: string) => {
    setSaved((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
    toast(saved.includes(id) ? 'Removed from saved' : 'Profile saved')
  }
  const interest = (id: string) => {
    setSent((s) => [...s, id])
    toast('Interest sent respectfully')
  }
  const visible = (data ?? []).filter((m) => !passed.includes(m.id) && (tab !== 'saved' || saved.includes(m.id)))

  return (
    <div className="pt-safe">
      <Page className="pt-8 lg:pt-12">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Eyebrow>Kita Matrimony</Eyebrow>
            <h1 className="mt-2 font-brand text-[1.85rem] tracking-wide">Introductions</h1>
          </div>
          <DemoBadge className="mt-1" />
        </div>

        <Card className="mt-6 flex items-center gap-3 px-4 py-3.5">
          <ShieldCheck className="size-5 shrink-0 text-gold" strokeWidth={1.5} />
          <p className="text-xs leading-relaxed text-silver">Your matrimonial profile is private and separate from your community profile. Photographs remain hidden until mutual acceptance.</p>
        </Card>

        <div className="no-scrollbar -mx-5 mt-6 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:px-0">
          {(['suggested', 'interests', 'saved'] as Tab[]).map((t) => (
            <Chip key={t} active={t === tab} onClick={() => setTab(t)}>
              {t === 'suggested' ? 'Suggested' : t === 'interests' ? 'Interests' : `Saved${saved.length ? ` · ${saved.length}` : ''}`}
            </Chip>
          ))}
        </div>

        <div className="mt-6 pb-10">
          {tab === 'interests' ? (
            <Interests />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {loading && [0, 1].map((i) => <Skeleton key={i} className="h-80 rounded-card" />)}
              {error && <ErrorState onRetry={reload} />}
              {!loading && visible.length === 0 && (
                <div className="lg:col-span-2">
                  <EmptyState
                    icon={<Bookmark className="size-5" strokeWidth={1.5} />}
                    title={tab === 'saved' ? 'No saved profiles yet' : 'You are all caught up'}
                    body={tab === 'saved' ? 'Save profiles you would like to revisit or discuss with family.' : 'New introductions appear as members complete their profiles.'}
                  />
                </div>
              )}
              {visible.map((m, i) => (
                <div key={m.id} className="animate-fade-up" style={{ animationDelay: `${i * 90}ms` }}>
                  <MatchCard
                    match={m}
                    saved={saved.includes(m.id)}
                    sent={sent.includes(m.id)}
                    onSave={() => toggleSave(m.id)}
                    onInterest={() => interest(m.id)}
                    onPass={() => setPassed((p) => [...p, m.id])}
                    onOpen={() => setOpen(m)}
                  />
                </div>
              ))}
            </div>
          )}
          <p className="mx-auto mt-8 flex max-w-md items-start gap-2 text-[0.7rem] leading-relaxed text-silver">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            Compatibility reflects overlap in preferences and values both members chose to share. It is a starting point for conversation, not a guarantee of a successful marriage.
          </p>
        </div>
      </Page>

      <MatchDetail match={open} onClose={() => setOpen(null)} />
    </div>
  )
}

function MatchCard({ match: m, saved, sent, onSave, onInterest, onPass, onOpen }: { match: SuggestedMatch; saved: boolean; sent: boolean; onSave: () => void; onInterest: () => void; onPass: () => void; onOpen: () => void }) {
  return (
    <Card className="group transition-colors duration-300 hover:border-gold/30">
      <button onClick={onOpen} className="block w-full text-left">
        <div className="relative flex h-44 items-center justify-center overflow-hidden border-b border-gunmetal bg-gradient-to-br from-graphite to-obsidian">
          <Songket opacity={0.05} />
          <Avatar initials={m.initials} size={84} gold />
          {m.photoHidden && (
            <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-pill bg-black/50 px-3 py-1.5 text-[0.62rem] uppercase tracking-[0.14em] text-[#C8C8C8] backdrop-blur">
              <EyeOff className="size-3" /> Photo private
            </span>
          )}
          <div className="absolute right-4 top-4 rounded-full bg-carbon/80 p-1 backdrop-blur">
            <CompatibilityRing score={m.compatibility.score} size={58} />
          </div>
        </div>
        <div className="p-5">
          <p className="flex items-center gap-1.5 font-display text-lg font-semibold">
            {m.firstName}, {m.age} {m.verified && <Verified />}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-silver">
            <MapPin className="size-3" /> {m.district} · {m.profession}
          </p>
          <ul className="mt-4 flex flex-col gap-1.5">
            {m.compatibility.highlights.slice(0, 2).map((h) => (
              <li key={h} className="flex items-center gap-2 text-[0.8rem] text-pearl/85">
                <span className="size-1 rotate-45 bg-gold" /> {h}
              </li>
            ))}
          </ul>
          {m.familyInvolved && (
            <p className="mt-3 flex items-center gap-1.5 text-[0.72rem] text-gold">
              <Users className="size-3.5" /> Family involved in this search
            </p>
          )}
        </div>
      </button>
      <div className="flex items-center gap-2 px-5 pb-5">
        <button onClick={onPass} aria-label="Not for me" className="grid size-11 place-items-center rounded-full border border-gunmetal text-silver transition-colors hover:text-pearl active:scale-95">
          <X className="size-4" />
        </button>
        <button onClick={onSave} aria-label="Save" aria-pressed={saved} className={cn('grid size-11 place-items-center rounded-full border transition-colors active:scale-95', saved ? 'border-gold/60 text-gold' : 'border-gunmetal text-silver hover:text-pearl')}>
          <Bookmark className={cn('size-4', saved && 'fill-gold')} />
        </button>
        <Button className="flex-1" size="md" onClick={onInterest} disabled={sent} variant={sent ? 'outline' : 'primary'} icon={sent ? <Check className="size-4" /> : <Heart className="size-4" strokeWidth={1.8} />}>
          {sent ? 'Interest sent' : 'Express interest'}
        </Button>
      </div>
    </Card>
  )
}

function MatchDetail({ match: m, onClose }: { match: SuggestedMatch | null; onClose: () => void }) {
  const toast = useToast()
  return (
    <Sheet open={!!m} onClose={onClose} title={m ? `${m.firstName}, ${m.age}` : ''}>
      {m && (
        <div>
          <div className="flex items-center gap-5">
            <CompatibilityRing score={m.compatibility.score} size={92} stroke={3.5} />
            <div>
              <p className="text-sm text-pearl">{m.profession}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-silver">
                <GraduationCap className="size-3.5" /> {m.education}
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-silver">
                <MapPin className="size-3.5" /> {m.district}
              </p>
            </div>
          </div>
          <p className="mt-6 text-[0.92rem] leading-relaxed text-pearl/90">“{m.about}”</p>

          <h4 className="mt-8 text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-gold">Why you were introduced</h4>
          <div className="mt-4 flex flex-col gap-3.5">
            {m.compatibility.categories.map((c) => (
              <div key={c.key}>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="text-silver">{CATEGORY_LABEL[c.key]}</span>
                  <span className="text-pearl">{c.score === null ? 'Not shared' : `${c.score}%`}</span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-gunmetal">
                  <div className="h-full rounded-full bg-gradient-to-r from-gold to-platinum transition-all duration-1000 ease-lux" style={{ width: `${c.score ?? 0}%` }} />
                </div>
              </div>
            ))}
          </div>
          <ul className="mt-6 flex flex-col gap-2">
            {m.compatibility.highlights.map((h) => (
              <li key={h} className="flex items-center gap-2.5 text-sm text-pearl/85">
                <span className="size-1.5 rotate-45 border border-gold" /> {h}
              </li>
            ))}
          </ul>
          <p className="mt-6 rounded-2xl border border-gunmetal bg-carbon p-4 text-[0.72rem] leading-relaxed text-silver">
            Based only on answers you both provided. Scores are not a prediction of relationship success.
          </p>
          <div className="mt-6 flex gap-2 border-t border-gunmetal pt-5">
            <Button variant="ghost" size="sm" icon={<Flag className="size-3.5" />} onClick={() => { toast('Report submitted to moderators'); onClose() }}>
              Report
            </Button>
            <Button variant="ghost" size="sm" icon={<Ban className="size-3.5" />} onClick={() => { toast(`${m.firstName} has been blocked`); onClose() }}>
              Block
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  )
}

function Interests() {
  const toast = useToast()
  const { data, loading, setData } = useAsync(api.matrimony.interests)
  if (loading) return <Skeleton className="h-40 rounded-card" />
  const respond = (id: string, status: 'accepted' | 'declined') => {
    setData((d) => d?.map((i) => (i.id === id ? { ...i, status } : i)) ?? null)
    toast(status === 'accepted' ? 'Accepted — private messaging is now open' : 'Declined privately')
  }
  if (!data?.length) return <EmptyState title="No interests yet" body="Interests you send and receive will appear here." />
  return (
    <div className="flex flex-col gap-3">
      {data.map((i) => {
        const m = allMatches.find((x) => x.id === i.matchId)!
        return (
          <Card key={i.id} className="flex items-center gap-4 p-4">
            <Avatar initials={m.initials} size={48} gold />
            <div className="min-w-0 flex-1">
              <p className="text-[0.92rem] font-medium">
                {m.firstName}, {m.age}
              </p>
              <p className="text-xs text-silver">
                {i.direction === 'received' ? 'Sent you an interest' : 'You sent an interest'} · {i.when}
              </p>
            </div>
            {i.direction === 'received' && i.status === 'pending' ? (
              <div className="flex gap-2">
                <button onClick={() => respond(i.id, 'declined')} aria-label="Decline" className="grid size-10 place-items-center rounded-full border border-gunmetal text-silver hover:text-pearl">
                  <X className="size-4" />
                </button>
                <button onClick={() => respond(i.id, 'accepted')} aria-label="Accept" className="grid size-10 place-items-center rounded-full bg-gold text-on-gold">
                  <Check className="size-4" />
                </button>
              </div>
            ) : (
              <span className={cn('rounded-pill border px-3 py-1 text-[0.65rem] uppercase tracking-[0.14em]', i.status === 'accepted' ? 'border-gold/50 text-gold' : 'border-gunmetal text-silver')}>{i.status}</span>
            )}
          </Card>
        )
      })}
    </div>
  )
}
