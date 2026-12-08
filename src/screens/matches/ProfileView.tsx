import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { Ban, Bookmark, Check, EyeOff, Flag, Heart, MessageCircle, Pencil, Undo2, X } from 'lucide-react'
import { OPTION_LABEL, QUESTIONS, SCALE_LABELS, SECTIONS, type Answers } from '@/lib/compatibility'
import { initials } from '@/data/matrimony'
import { matrimonyService, type MatchCard, type Preview, type ProfileSummary } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Songket } from '@/components/brand/Songket'
import { Button } from '@/components/ui/Button'
import { Avatar, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'
import { CompatDetails, ConfirmSheet, Facts, PrivacyNote, ReportSheet, TrustBadges, usePhotoUrls } from './shared'

const isCard = (p: MatchCard | Preview): p is MatchCard => 'compatibility' in p

/** The profile as eligible members see it (also used for the owner's preview). */
export function PreviewCard({ p, photos }: { p: ProfileSummary & { answers?: Answers; shared_sections?: string[] }; photos?: string[] }) {
  const urls = usePhotoUrls(photos ?? [])
  return (
    <Card>
      <div className="relative flex items-center gap-5 overflow-hidden border-b border-gunmetal bg-gradient-to-br from-graphite to-obsidian p-6">
        <Songket opacity={0.05} />
        <Avatar initials={initials(p.first_name)} size={76} gold />
        <div className="relative min-w-0">
          <h2 className="font-display text-2xl font-semibold">
            {p.first_name}, {p.age}
          </h2>
          <TrustBadges p={p} className="mt-2" />
        </div>
      </div>
      <div className="flex flex-col gap-4 p-4 sm:gap-6 sm:p-6">
        {photos && photos.length > 0 ? (
          <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
            {photos.map((path) => (
              <div key={path} className="aspect-[4/5] w-44 shrink-0 snap-start overflow-hidden rounded-2xl border border-gunmetal bg-graphite">
                {urls[path] ? <img src={urls[path]} alt={`${p.first_name}’s shared photograph`} className="size-full object-cover" referrerPolicy="no-referrer" /> : <Skeleton className="size-full rounded-none" />}
              </div>
            ))}
          </div>
        ) : (
          <p className="flex items-center gap-2 text-xs text-silver">
            <EyeOff className="size-3.5 text-gold" /> {p.photo_count ? `${p.photo_count} private photograph${p.photo_count > 1 ? 's' : ''} — shared only after mutual acceptance and with permission` : 'No photographs'}
          </p>
        )}
        <details className="rounded-2xl border border-gunmetal p-3"><summary className="cursor-pointer py-2 text-sm font-medium text-gold">Personal details</summary><div className="pt-3"><Facts p={p}/></div></details>
        {p.about && (
          <section>
            <h3 className="mb-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">About me</h3>
            <p className="whitespace-pre-line text-[0.92rem] leading-relaxed text-pearl/90">{p.about}</p>
          </section>
        )}
        {p.intentions && (
          <details className="rounded-2xl border border-gunmetal p-3"><summary className="cursor-pointer py-2 text-sm font-medium text-gold">Marriage intentions</summary><p className="whitespace-pre-line pt-2 text-sm leading-relaxed text-pearl/90">{p.intentions}</p></details>
        )}
        {p.answers && Object.keys(p.answers).length > 0 && <details className="rounded-2xl border border-gunmetal p-3"><summary className="cursor-pointer py-2 text-sm font-medium text-gold">Shared questionnaire answers</summary><div className="space-y-5 pt-3"><SharedAnswers answers={p.answers}/></div></details>}
        {p.family_involved && <p className="text-xs text-silver">A family representative supports this search.</p>}
      </div>
    </Card>
  )
}

function SharedAnswers({ answers }: { answers: Answers }) {
  return (
    <>
      {SECTIONS.map((s) => {
        const qs = QUESTIONS.filter((q) => q.section === s.key && answers[q.key] !== undefined)
        if (!qs.length) return null
        return (
          <section key={s.key}>
            <h3 className="mb-3 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">{s.title}</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              {qs.map((q) => {
                const v = answers[q.key]
                const text = q.kind === 'scale' ? SCALE_LABELS[Number(v) - 1] : Array.isArray(v) ? v.map((x) => OPTION_LABEL[x] ?? x).join(', ') : OPTION_LABEL[String(v)] ?? String(v)
                return (
                  <div key={q.key}>
                    <dt className="text-[0.7rem] text-silver">{q.prompt}</dt>
                    <dd className="mt-0.5 text-sm text-pearl">{text}</dd>
                  </div>
                )
              })}
            </dl>
          </section>
        )
      })}
    </>
  )
}

export function ProfileView() {
  return (
    <GuestGate title="Matrimony" body="Matrimonial profiles are visible only to eligible members who have opted in.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { pid = '' } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.view(pid), [pid])
  const card = data && isCard(data) ? data : null
  const photos = useAsync(() => (card?.relationship.photos_shared_with_me ? matrimonyService.photosOf(pid) : Promise.resolve([] as string[])), [pid, card?.relationship.photos_shared_with_me])
  const [sheet, setSheet] = useState<'interest' | 'report' | 'block' | 'accept' | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  if (data && !isCard(data)) return <Navigate to="/matches/preview" replace />
  const act = async (key: string, fn: () => Promise<unknown>, msg: string, after?: () => void) => {
    setBusy(key)
    try {
      await fn()
      toast(msg)
      if (after) after()
      else reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const rel = card?.relationship
  const interest = rel?.interest
  const pendingReceived = interest?.direction === 'received' && interest.status === 'pending'
  const pendingSent = interest?.direction === 'sent' && interest.status === 'pending'

  return (
    <>
      <PageHeader title={card ? card.first_name : 'Profile'} />
      <Page className="flex flex-col gap-6 py-6 pb-16">
        {loading && <Skeleton className="h-96 rounded-card" />}
        {error && (
          <EmptyState
            title="Profile not available"
            body="This profile may be hidden, paused, or no longer eligible for you. Profiles you have blocked, or that have blocked you, are never shown."
            action={
              <Button variant="outline" onClick={() => nav('/matches')}>
                Back to introductions
              </Button>
            }
          />
        )}
        {card && (
          <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
            <div className="flex flex-col gap-6">
              <PreviewCard p={card} photos={photos.data ?? []} />
            </div>
            <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
              <Card gold className="p-5">
                {rel?.introduction_id ? (
                  <>
                    <p className="text-sm text-pearl">You have both accepted this introduction.</p>
                    <Link to="/matches?tab=introductions" className="mt-4 block">
                      <Button block icon={<MessageCircle className="size-4" />}>
                        Open introduction
                      </Button>
                    </Link>
                  </>
                ) : pendingReceived ? (
                  <>
                    <p className="text-sm text-pearl">{card.first_name} has expressed interest in you.</p>
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <Button variant="outline" icon={<X className="size-4" />} loading={busy === 'decline'} onClick={() => act('decline', () => matrimonyService.respond(interest!.id, false), 'Declined privately')}>
                        Decline
                      </Button>
                      <Button icon={<Check className="size-4" />} onClick={() => setSheet('accept')}>
                        Accept
                      </Button>
                    </div>
                  </>
                ) : pendingSent ? (
                  <>
                    <p className="text-sm text-pearl">Interest sent. {card.first_name} will decide privately.</p>
                    <Button block variant="ghost" className="mt-4 border border-gunmetal" icon={<Undo2 className="size-4" />} loading={busy === 'withdraw'} onClick={() => act('withdraw', () => matrimonyService.withdrawInterest(interest!.id), 'Interest withdrawn')}>
                      Withdraw interest
                    </Button>
                  </>
                ) : rel?.can_send ? (
                  <>
                    <p className="text-sm text-silver">Interested in getting to know {card.first_name}? They will be notified privately and can accept or decline.</p>
                    <Button block className="mt-4" icon={<Heart className="size-4" strokeWidth={1.8} />} onClick={() => setSheet('interest')}>
                      Express interest
                    </Button>
                  </>
                ) : (
                  <p className="text-sm text-silver">{interest?.status === 'declined' && interest.direction === 'sent' ? 'Your earlier interest was not taken forward.' : 'You cannot send an interest to this member right now.'}</p>
                )}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button size="sm" variant="ghost" className={cn('border', rel?.saved ? 'border-gold/50 text-gold' : 'border-gunmetal')} icon={<Bookmark className={cn('size-3.5', rel?.saved && 'fill-gold')} />} loading={busy === 'save'} onClick={() => act('save', () => matrimonyService.setSaved(pid, !rel?.saved), rel?.saved ? 'Removed from saved' : 'Profile saved')}>
                    {rel?.saved ? 'Saved' : 'Save'}
                  </Button>
                  {!rel?.introduction_id && !interest?.status?.match(/pending/) && (
                    <Button size="sm" variant="ghost" className="border border-gunmetal" loading={busy === 'dismiss'} onClick={() => act('dismiss', () => matrimonyService.setDismissed(pid, true), 'Hidden from your suggestions', () => nav('/matches'))}>
                      Not for me
                    </Button>
                  )}
                </div>
              </Card>
              <Card className="p-5">
                <CompatDetails c={card.compatibility} />
                {card.preference_fit.total > 0 && (
                  <p className="mt-4 text-xs text-silver">
                    Meets {card.preference_fit.met} of {card.preference_fit.total} of your flexible preferences. All of your essential requirements are met.
                  </p>
                )}
              </Card>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" icon={<Flag className="size-3.5" />} onClick={() => setSheet('report')}>
                  Report
                </Button>
                <Button size="sm" variant="ghost" icon={<Ban className="size-3.5" />} onClick={() => setSheet('block')}>
                  Block
                </Button>
              </div>
            </aside>
          </div>
        )}
      </Page>
      {card && (
        <>
          <ConfirmSheet
            open={sheet === 'interest'}
            onClose={() => setSheet(null)}
            title="Express interest"
            confirm="Send interest respectfully"
            body={`${card.first_name} will receive a private notification without your details. If they accept, you will both be able to message each other. Photographs stay private until each of you chooses to share them.`}
            onConfirm={async () => {
              await matrimonyService.sendInterest(pid)
              toast('Interest sent respectfully')
              reload()
            }}
          />
          <ConfirmSheet
            open={sheet === 'accept'}
            onClose={() => setSheet(null)}
            title={`Accept ${card.first_name}’s interest`}
            confirm="Accept introduction"
            body="Accepting confirms mutual consent and opens a private conversation between you. Your photographs remain private until you choose to share them. Either of you can end the introduction at any time."
            onConfirm={async () => {
              await matrimonyService.respond(interest!.id, true)
              toast('Introduction accepted — you can now message each other')
              reload()
            }}
          />
          <ConfirmSheet
            open={sheet === 'block'}
            onClose={() => setSheet(null)}
            title={`Block ${card.first_name}`}
            tone="danger"
            confirm="Block"
            body="You will no longer see each other in Matrimony. Any introduction ends immediately, pending interests are cancelled and photograph access is revoked. You can unblock later from Safety & reporting."
            onConfirm={async () => {
              await matrimonyService.block(pid)
              toast(`${card.first_name} has been blocked`)
              nav('/matches', { replace: true })
            }}
          />
          <ReportSheet open={sheet === 'report'} onClose={() => setSheet(null)} pid={pid} name={card.first_name} onDone={() => nav('/matches')} />
        </>
      )}
    </>
  )
}

export function SelfPreview() {
  return (
    <GuestGate title="Matrimony" body="Sign in to preview your matrimonial profile.">
      <SelfInner />
    </GuestGate>
  )
}
function SelfInner() {
  const { data, loading, error, reload } = useAsync(() => matrimonyService.preview(), [])
  return (
    <>
      <PageHeader
        title="Preview"
        right={
          <Link to="/matches/profile" aria-label="Edit profile" className="grid size-10 place-items-center rounded-full text-gold hover:bg-pearl/5">
            <Pencil className="size-4" />
          </Link>
        }
      />
      <Page className="flex flex-col gap-5 py-6 pb-16">
        <PrivacyNote>This is how eligible members see your profile. Photographs are never shown here to others unless you share them within an accepted introduction.</PrivacyNote>
        {loading && <Skeleton className="h-96 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data && <PreviewCard p={data} />}
        {data && (
          <Link to="/matches/settings" className="text-xs text-gold">
            Choose which questionnaire sections appear on your profile
          </Link>
        )}
      </Page>
    </>
  )
}
