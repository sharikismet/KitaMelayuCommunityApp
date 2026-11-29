import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Bell, BellOff, CalendarDays, Crown, Globe, LayoutDashboard, Mail, MapPin, Megaphone, Phone, UserPlus, Users } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { associationService, canOrganize, ROLE_LABEL, type Association, type Membership } from '@/services/associations'
import { eventService } from '@/services/events'
import { useAsync } from '@/hooks/useAsync'
import { useMedia } from '@/hooks/useMedia'
import { relative } from '@/lib/colombo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, ErrorState, Skeleton, Toggle, Verified } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { NotFound } from '@/screens/NotFound'
import { EventRow } from '@/screens/events/shared'
import { Gallery } from '@/screens/events/Gallery'
import { AssocCover, AssocLogo } from './shared'

export function AssociationProfile() {
  const { id = '' } = useParams()
  const { session } = useApp()
  const toast = useToast()
  const uid = session?.user?.id
  const [a, setA] = useState<Association | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading')
  const [error, setError] = useState<string>()
  const [m, setM] = useState<Membership | null>(null)
  const [following, setFollowing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const media = useMedia([a?.logo_path, a?.cover_path])

  const load = useCallback(async () => {
    try {
      const row = await associationService.get(id)
      if (!row) return setState('missing')
      setA(row)
      setState('ready')
      if (uid) {
        const [mem, f] = await Promise.all([associationService.membership(id, uid), associationService.isFollowing(id, uid)])
        setM(mem)
        setFollowing(f)
      }
    } catch (e) {
      setError((e as Error).message)
      setState('error')
    }
  }, [id, uid])
  useEffect(() => {
    void load()
  }, [load])

  const committee = useAsync(() => (a?.status === 'approved' || m ? associationService.committee(id) : Promise.resolve([])), [id, a?.status, m?.role])
  const events = useAsync(() => (a ? eventService.byAssociation(id) : Promise.resolve([])), [id, a?.id])
  const news = useAsync(() => (a ? associationService.announcements(id) : Promise.resolve([])), [id, a?.id, m?.status])
  const covers = useMedia((events.data ?? []).map((e) => e.cover_path))
  const transfer = useAsync(() => (uid && m?.status === 'active' ? associationService.transfer(id) : Promise.resolve(null)), [id, uid, m?.role, m?.status])

  if (state === 'missing') return <NotFound />

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const follow = () =>
    act('follow', async () => {
      await associationService.follow(id, uid!, !following)
      setFollowing(!following)
      setA((x) => (x ? { ...x, follower_count: x.follower_count + (following ? -1 : 1) } : x))
      toast(following ? 'Unfollowed' : 'Following — you will hear about new events')
    })
  const join = () =>
    act('join', async () => {
      const s = await associationService.requestJoin(id)
      toast(s === 'active' ? 'You are already a member' : 'Membership requested')
      await load()
    })
  const leave = () =>
    act('leave', async () => {
      await associationService.removeMember(id, uid!)
      toast(m?.status === 'pending' ? 'Request withdrawn' : 'You have left the organisation')
      await load()
    })
  const respondTransfer = (accept: boolean) =>
    act(accept ? 'accept' : 'decline', async () => {
      if (accept) await associationService.acceptTransfer(id)
      else await associationService.cancelTransfer(id)
      toast(accept ? 'You are now the owner of this organisation' : 'Ownership offer declined')
      transfer.reload()
      await load()
    })

  const active = m?.status === 'active'
  const upcoming = (events.data ?? []).filter((e) => new Date(e.starts_at).getTime() >= Date.now() && e.status === 'approved')
  const past = (events.data ?? []).filter((e) => new Date(e.starts_at).getTime() < Date.now())

  return (
    <>
      <PageHeader title={a?.name ?? 'Association'} />
      {state === 'loading' && (
        <Page className="space-y-4 py-6">
          <Skeleton className="h-48 rounded-card" />
        </Page>
      )}
      {state === 'error' && (
        <Page className="py-6">
          <ErrorState message={error} onRetry={load} />
        </Page>
      )}
      {state === 'ready' && a && (
        <div className="pb-14">
          <div className="mx-auto max-w-3xl lg:px-8 lg:pt-6">
            <AssocCover url={media[a.cover_path ?? '']} className="h-40 lg:h-56 lg:rounded-card" />
          </div>
          <Page className="-mt-10 flex flex-col gap-6">
            <div className="relative flex items-end gap-4">
              <AssocLogo a={a} url={media[a.logo_path ?? '']} size={84} className="border-gold/40 shadow-lux" />
            </div>
            <div>
              <h1 className="flex items-center gap-2 text-[1.6rem] font-semibold leading-tight">
                {a.name} {a.verified && <Verified className="size-5" />}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-silver">
                {a.district && (
                  <span className="flex items-center gap-1">
                    <MapPin className="size-3" /> {a.district}
                  </span>
                )}
                {a.founded_year && <span>Founded {a.founded_year}</span>}
                <span className="flex items-center gap-1">
                  <Users className="size-3" /> {a.member_count} members · {a.follower_count} followers
                </span>
              </p>
            </div>

            {a.status !== 'approved' && (
              <Card className={a.status === 'pending' ? 'p-4' : a.status === 'cancelled' ? 'border-amber-400/30 p-4' : 'border-red-400/30 p-4'}>
                <p className="text-sm font-medium">{a.status === 'pending' ? 'Awaiting verification' : a.status === 'cancelled' ? 'Suspended by Kita Melayu' : 'Not verified'}</p>
                <p className="mt-1 text-xs text-silver">
                  {a.status === 'pending'
                    ? 'Only members and administrators can see this profile until it is verified.'
                    : a.status === 'cancelled'
                      ? `This organisation is temporarily hidden. Its events are unavailable and new registrations, publishing and uploads are paused.${a.review_note ? ` Note: ${a.review_note}` : ''}`
                      : a.review_note}
                </p>
              </Card>
            )}

            {transfer.data && transfer.data.to_user === uid && new Date(transfer.data.expires_at).getTime() > Date.now() && (
              <Card gold className="p-5">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <Crown className="size-4 text-gold" /> You have been offered ownership
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-silver">
                  The current owner wants to transfer {a.name} to you. As owner you become solely responsible for membership, officer roles, the profile and announcements. The current owner will become President. Offer expires {relative(transfer.data.expires_at)}.
                </p>
                <div className="mt-4 flex gap-2">
                  <Button size="sm" loading={busy === 'accept'} onClick={() => respondTransfer(true)}>
                    Accept ownership
                  </Button>
                  <Button size="sm" variant="ghost" className="border border-gunmetal" loading={busy === 'decline'} onClick={() => respondTransfer(false)}>
                    Decline
                  </Button>
                </div>
              </Card>
            )}

            <div className="flex flex-wrap gap-2">
              {a.status === 'approved' && session?.kind === 'user' && (
                <Button size="sm" variant={following ? 'ghost' : 'outline'} className={following ? 'border border-gunmetal' : ''} loading={busy === 'follow'} icon={following ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />} onClick={follow}>
                  {following ? 'Following' : 'Follow'}
                </Button>
              )}
              {a.status === 'approved' && session?.kind === 'user' && !m && (
                <Button size="sm" loading={busy === 'join'} icon={<UserPlus className="size-3.5" />} onClick={join}>
                  Request to join
                </Button>
              )}
              {m?.status === 'pending' && (
                <Button size="sm" variant="ghost" className="border border-gunmetal" loading={busy === 'leave'} onClick={leave}>
                  Withdraw request
                </Button>
              )}
              {active && canOrganize(m!.role) && (
                <Link to={`/associations/${a.id}/manage`}>
                  <Button size="sm" icon={<LayoutDashboard className="size-3.5" />}>
                    {m!.role === 'owner' ? 'Owner dashboard' : 'Organiser dashboard'}
                  </Button>
                </Link>
              )}
              {session?.kind !== 'user' && a.status === 'approved' && (
                <Link to="/auth/login">
                  <Button size="sm" variant="outline">
                    Sign in to follow or join
                  </Button>
                </Link>
              )}
            </div>
            {active && (
              <p className="-mt-3 text-xs text-silver">
                Your officially assigned role: <span className="text-pearl">{ROLE_LABEL[m!.role]}</span>
                {m!.role !== 'owner' && (
                  <>
                    {' · '}
                    <button onClick={leave} className="text-gold">
                      Leave
                    </button>
                  </>
                )}
              </p>
            )}

            {(a.description || a.history) && (
              <section>
                <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">About</h2>
                {a.description && <p className="whitespace-pre-line text-[0.95rem] leading-relaxed text-pearl/90">{a.description}</p>}
                {a.history && (
                  <>
                    <h3 className="mb-2 mt-5 font-brand text-sm tracking-[0.18em] text-gold">HISTORY</h3>
                    <p className="whitespace-pre-line text-[0.92rem] leading-relaxed text-pearl/85">{a.history}</p>
                  </>
                )}
              </section>
            )}

            {(a.contact_email || a.contact_phone || a.website) && (
              <Card className="divide-y divide-gunmetal">
                {a.contact_phone && (
                  <a href={`tel:${a.contact_phone.replace(/[^\d+]/g, '')}`} className="flex items-center gap-3 px-5 py-3.5 text-sm">
                    <Phone className="size-4 text-gold" /> {a.contact_phone}
                  </a>
                )}
                {a.contact_email && (
                  <a href={`mailto:${a.contact_email}`} className="flex items-center gap-3 px-5 py-3.5 text-sm">
                    <Mail className="size-4 text-gold" /> {a.contact_email}
                  </a>
                )}
                {a.website && (
                  <a href={a.website} target="_blank" rel="noreferrer noopener" className="flex items-center gap-3 px-5 py-3.5 text-sm">
                    <Globe className="size-4 text-gold" /> {a.website.replace(/^https?:\/\//, '')}
                  </a>
                )}
              </Card>
            )}

            {(committee.data?.length ?? 0) > 0 && (
              <section>
                <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Committee</h2>
                <Card className="divide-y divide-gunmetal">
                  {committee.data!.map((c, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 px-5 py-3">
                      <p className="text-sm">
                        {c.full_name}
                        {c.is_founder && <span className="ml-2 rounded-pill border border-gunmetal px-2 py-0.5 text-[0.56rem] uppercase tracking-[0.14em] text-silver">Founder</span>}
                      </p>
                      <p className="text-xs text-gold">{ROLE_LABEL[c.role]}</p>
                    </div>
                  ))}
                </Card>
              </section>
            )}
            {active && m!.role !== 'member' && <CommitteeConsent id={a.id} m={m!} onSaved={() => { void load(); committee.reload() }} />}

            <section>
              <h2 className="mb-3 flex items-center gap-2 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">
                <CalendarDays className="size-3.5" /> Upcoming events
              </h2>
              <div className="flex flex-col gap-3">
                {upcoming.length === 0 && <p className="rounded-card border border-dashed border-gunmetal px-5 py-6 text-center text-xs text-silver">No upcoming events.</p>}
                {upcoming.map((e) => (
                  <EventRow key={e.id} e={e} cover={covers[e.cover_path ?? '']} />
                ))}
              </div>
            </section>

            {(news.data?.length ?? 0) > 0 && (
              <section>
                <h2 className="mb-3 flex items-center gap-2 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">
                  <Megaphone className="size-3.5" /> Announcements
                </h2>
                <div className="flex flex-col gap-3">
                  {news.data!.map((n) => (
                    <Card key={n.id} className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-medium">{n.title}</p>
                        <span className="shrink-0 text-[0.68rem] text-silver">{relative(n.created_at)}</span>
                      </div>
                      {n.members_only && <p className="mt-1 text-[0.6rem] uppercase tracking-[0.16em] text-gold">Members only</p>}
                      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-pearl/85">{n.body}</p>
                    </Card>
                  ))}
                </div>
              </section>
            )}

            {past.length > 0 && (
              <section>
                <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Past events</h2>
                <div className="flex flex-col gap-3">
                  {past.slice(0, 6).map((e) => (
                    <EventRow key={e.id} e={e} cover={covers[e.cover_path ?? '']} />
                  ))}
                </div>
              </section>
            )}

            <Gallery kind="association" ownerId={a.id} canEdit={!!active && canOrganize(m!.role) && a.status === 'approved'} />
          </Page>
        </div>
      )}
    </>
  )
}

function CommitteeConsent({ id, m, onSaved }: { id: string; m: Membership; onSaved: () => void }) {
  const toast = useToast()
  const [visible, setVisible] = useState(m.show_on_profile)
  const save = async (v: boolean) => {
    setVisible(v)
    try {
      await associationService.setCommitteeListing(id, v)
      toast(v ? 'You are listed on the committee' : 'Removed from the public committee list')
      onSaved()
    } catch (e) {
      setVisible(!v)
      toast((e as Error).message)
    }
  }
  return (
    <Card className="p-5">
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <p className="text-[0.6rem] font-semibold uppercase tracking-[0.18em] text-silver">Officially assigned role</p>
          <p className="mt-1 font-display text-[1rem] font-medium text-gold">{ROLE_LABEL[m.role]}</p>
          <p className="mt-1 text-xs leading-relaxed text-silver">Roles are assigned by the organisation’s owner and cannot be edited here. Your name and role appear publicly only with your consent.</p>
        </div>
        <Toggle label="Show me on the public committee list" checked={visible} onChange={(v) => void save(v)} />
      </div>
    </Card>
  )
}
