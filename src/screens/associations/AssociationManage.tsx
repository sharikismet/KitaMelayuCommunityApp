import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Check, Crown, Pencil, Plus, ShieldAlert, Trash2, X } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { associationService, ASSIGNABLE_ROLES, canManage, canOrganize, ROLE_LABEL, ROLE_PERMISSIONS, type AssocRole, type Association, type MemberRow, type Membership } from '@/services/associations'
import { eventService } from '@/services/events'
import { useAsync } from '@/hooks/useAsync'
import { formatRange, relative } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Card, Chip, EmptyState, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { Select } from '@/components/ui/FormBits'
import { useToast } from '@/components/ui/Toast'
import { EventStatus } from '@/screens/events/shared'
import { DraftActions } from '@/screens/events/DraftActions'
import { Gallery } from '@/screens/events/Gallery'
import { OrgStatusBadge } from './shared'

type Tab = 'overview' | 'requests' | 'members' | 'events' | 'announcements' | 'gallery' | 'ownership'
const OWNER_TABS: Tab[] = ['overview', 'requests', 'members', 'events', 'announcements', 'gallery', 'ownership']
const ORGANISER_TABS: Tab[] = ['overview', 'events', 'gallery']
const TAB_LABEL: Record<Tab, string> = {
  overview: 'Overview',
  requests: 'Requests',
  members: 'Members & roles',
  events: 'Events & drafts',
  announcements: 'Announcements',
  gallery: 'Gallery',
  ownership: 'Ownership',
}

const H2 = ({ children }: { children: ReactNode }) => <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">{children}</h2>

/**
 * Role-specific organisation dashboard. The owner governs the organisation; presidents and
 * event organisers manage events only. The database enforces every permission independently.
 */
export function AssociationManage() {
  return (
    <GuestGate title="Organisation dashboard" body="Sign in to manage your organisation.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { id = '' } = useParams()
  const { session } = useApp()
  const uid = session?.user?.id ?? ''
  const [params, setParams] = useSearchParams()
  const [a, setA] = useState<Association | null>(null)
  const [m, setM] = useState<Membership | null | undefined>(undefined)

  const load = () =>
    Promise.all([associationService.get(id), associationService.membership(id, uid)])
      .then(([x, y]) => {
        setA(x)
        setM(y)
      })
      .catch(() => setM(null))
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, uid])

  if (m === undefined)
    return (
      <>
        <PageHeader title="Organisation dashboard" />
        <Page className="py-6">
          <Skeleton className="h-64 rounded-card" />
        </Page>
      </>
    )
  if (!a || !m || m.status !== 'active' || !canOrganize(m.role))
    return (
      <>
        <PageHeader title="Organisation dashboard" />
        <Page className="py-10">
          <EmptyState
            icon={<ShieldAlert className="size-5" strokeWidth={1.5} />}
            title="No dashboard access"
            body={
              m?.status === 'active'
                ? `Your officially assigned role is ${ROLE_LABEL[m.role]}. ${ROLE_PERMISSIONS[m.role]} The dashboard is available to the owner, the president and event organisers.`
                : 'The dashboard is available to this organisation’s owner, president and event organisers.'
            }
            action={
              a ? (
                <Link to={`/associations/${a.id}`}>
                  <Button variant="outline">View organisation</Button>
                </Link>
              ) : undefined
            }
          />
        </Page>
      </>
    )

  const owner = canManage(m.role)
  const tabs = owner ? OWNER_TABS : ORGANISER_TABS
  const requested = params.get('tab') as Tab | null
  const tab: Tab = requested && tabs.includes(requested) ? requested : 'overview'
  const go = (t: Tab) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })

  return (
    <>
      <PageHeader
        title={a.name}
        right={
          owner ? (
            <Link to={`/associations/${a.id}/edit`} aria-label="Edit organisation profile" className="grid size-10 place-items-center rounded-full text-gold hover:bg-pearl/5">
              <Pencil className="size-4" />
            </Link>
          ) : undefined
        }
      />
      <Page className="py-6 pb-14">
        <Card gold className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[0.6rem] font-semibold uppercase tracking-[0.2em] text-silver">Your officially assigned role</p>
              <p className="mt-1 flex items-center gap-2 font-display text-[1.25rem] font-semibold text-gold">
                {owner && <Crown className="size-4" />} {ROLE_LABEL[m.role]}
              </p>
            </div>
            <OrgStatusBadge status={a.status} />
          </div>
          <p className="mt-3 text-xs leading-relaxed text-silver">{ROLE_PERMISSIONS[m.role]}</p>
          {a.status === 'pending' && <p className="mt-3 text-xs text-silver">Awaiting one-time platform verification. Events, announcements and galleries open once verified.</p>}
          {a.status === 'cancelled' && <p className="mt-3 text-xs text-amber-300 light:text-amber-700">Suspended by Kita Melayu{a.review_note ? `: ${a.review_note}` : ''}. Publishing, registrations and uploads are paused.</p>}
          {a.status === 'rejected' && <p className="mt-3 text-xs text-red-300 light:text-red-700">Not verified{a.review_note ? `: ${a.review_note}` : ''}.</p>}
        </Card>

        <div className="no-scrollbar -mx-5 mt-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-wrap lg:px-0">
          {tabs.map((t) => (
            <Chip key={t} active={tab === t} onClick={() => go(t)}>
              {TAB_LABEL[t]}
            </Chip>
          ))}
        </div>
        <div className="mt-5">
          {tab === 'overview' && <Overview a={a} owner={owner} go={go} />}
          {tab === 'requests' && owner && <Requests a={a} />}
          {tab === 'members' && owner && <Members a={a} />}
          {tab === 'events' && <Events a={a} />}
          {tab === 'announcements' && owner && <Announcements a={a} />}
          {tab === 'gallery' && (
            <div>
              {a.status !== 'approved' && <p className="mb-4 text-sm text-silver">Gallery uploads are available while the organisation is verified.</p>}
              <Gallery kind="association" ownerId={a.id} canEdit={a.status === 'approved'} title="Organisation gallery" />
            </div>
          )}
          {tab === 'ownership' && owner && <Ownership a={a} />}
        </div>
      </Page>
    </>
  )
}

function Overview({ a, owner, go }: { a: Association; owner: boolean; go: (t: Tab) => void }) {
  const rows: [string, string, string][] = [
    ['Owner', 'Membership, roles, committee, profile, announcements, ownership', 'Events, publishing, check-in, galleries'],
    ['President', '—', 'Events, publishing, check-in, galleries'],
    ['Event organiser', '—', 'Events, publishing, check-in, galleries'],
    ['Secretary · Treasurer · Committee', '—', 'Official positions shown with consent'],
    ['Member', '—', 'Registers for events'],
  ]
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4">
          <p className="font-display text-2xl font-semibold">{a.member_count}</p>
          <p className="text-xs text-silver">Members</p>
        </Card>
        <Card className="p-4">
          <p className="font-display text-2xl font-semibold">{a.follower_count}</p>
          <p className="text-xs text-silver">Followers</p>
        </Card>
      </div>
      <div className="flex flex-wrap gap-2">
        {a.status === 'approved' && (
          <Link to="/events/new">
            <Button size="sm" icon={<Plus className="size-3.5" />}>
              Create event
            </Button>
          </Link>
        )}
        <Button size="sm" variant="outline" onClick={() => go('events')}>
          Events & drafts
        </Button>
        {owner && (
          <Button size="sm" variant="outline" onClick={() => go('requests')}>
            Membership requests
          </Button>
        )}
      </div>
      <section>
        <H2>Who can do what</H2>
        <Card className="divide-y divide-gunmetal">
          {rows.map(([role, gov, ev]) => (
            <div key={role} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr_1fr] sm:gap-4">
              <p className="text-sm font-medium">{role}</p>
              <p className="text-xs text-silver">{gov}</p>
              <p className="text-xs text-silver">{ev}</p>
            </div>
          ))}
        </Card>
        <p className="mt-3 text-xs leading-relaxed text-silver">Events are published by your organisation directly. Kita Melayu administrators verify organisations once and act only on safety issues.</p>
      </section>
    </div>
  )
}

function useMemberActions(a: Association) {
  const toast = useToast()
  const q = useAsync(() => associationService.members(a.id), [a.id])
  const run = async (fn: () => Promise<void>, msg: string) => {
    try {
      await fn()
      toast(msg)
      q.reload()
    } catch (e) {
      toast((e as Error).message)
    }
  }
  return { ...q, run }
}

function Requests({ a }: { a: Association }) {
  const { data, loading, error, reload, run } = useMemberActions(a)
  const pending = data?.filter((x) => x.status === 'pending') ?? []
  return (
    <div>
      {loading && <Skeleton className="h-32 rounded-card" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && pending.length === 0 && <EmptyState title="No pending requests" body="New membership requests appear here and you are notified when they arrive." />}
      {pending.length > 0 && (
        <Card className="divide-y divide-gunmetal">
          {pending.map((p) => (
            <div key={p.user_id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{p.full_name ?? 'Member'}</p>
                <p className="text-[0.68rem] text-silver">Requested {relative(p.requested_at)}</p>
              </div>
              <button aria-label="Decline" onClick={() => run(() => associationService.reviewMember(a.id, p.user_id, false), 'Request declined')} className="grid size-9 place-items-center rounded-full border border-gunmetal text-silver hover:text-pearl">
                <X className="size-4" />
              </button>
              <button aria-label="Approve" onClick={() => run(() => associationService.reviewMember(a.id, p.user_id, true), 'Member approved')} className="grid size-9 place-items-center rounded-full bg-gold text-on-gold">
                <Check className="size-4" />
              </button>
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}

function Members({ a }: { a: Association }) {
  const { data, loading, error, reload, run } = useMemberActions(a)
  const active = data?.filter((x) => x.status === 'active') ?? []
  const order = (r: AssocRole) => ['owner', 'president', 'secretary', 'treasurer', 'organizer', 'committee', 'member'].indexOf(r)
  return (
    <div>
      {loading && <Skeleton className="h-40 rounded-card" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && (
        <>
          <H2>Members · {active.length}</H2>
          <Card className="divide-y divide-gunmetal">
            {[...active]
              .sort((x, y) => order(x.role) - order(y.role))
              .map((x) => (
                <div key={x.user_id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">
                      {x.full_name ?? 'Member'} {x.role === 'owner' && <span className="text-xs text-silver">(you)</span>}
                    </p>
                    <p className="text-[0.68rem] text-silver">{x.show_on_profile ? 'Listed publicly' : 'Not listed publicly'}</p>
                  </div>
                  {x.role === 'owner' ? (
                    <span className="flex items-center gap-1 text-xs text-gold">
                      <Crown className="size-3" /> Owner
                    </span>
                  ) : (
                    <>
                      <select
                        aria-label={`Role for ${x.full_name ?? 'member'}`}
                        value={x.role}
                        onChange={(e) => run(() => associationService.setRole(a.id, x.user_id, e.target.value as AssocRole), 'Role updated')}
                        className="h-9 rounded-pill border border-gunmetal bg-graphite px-3 text-xs text-pearl outline-none focus:border-gold/50"
                      >
                        {ASSIGNABLE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                      <RemoveButton m={x} onConfirm={() => run(() => associationService.removeMember(a.id, x.user_id), 'Member removed')} />
                    </>
                  )}
                </div>
              ))}
          </Card>
          <p className="mt-3 text-xs leading-relaxed text-silver">
            President and Event organiser can create, publish and manage events. Secretary, Treasurer and Committee are official positions without event or membership permissions. Members decide for themselves whether they appear on the public committee list. Ownership is changed only through the Ownership tab.
          </p>
        </>
      )}
    </div>
  )
}

function RemoveButton({ m, onConfirm }: { m: MemberRow; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(t)
  }, [armed])
  return armed ? (
    <button onClick={onConfirm} className="h-9 rounded-pill border border-red-400/40 px-3 text-xs text-red-300 light:text-red-700">
      Remove?
    </button>
  ) : (
    <button aria-label={`Remove ${m.full_name ?? 'member'}`} onClick={() => setArmed(true)} className="grid size-9 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-pearl">
      <Trash2 className="size-4" />
    </button>
  )
}

function Events({ a }: { a: Association }) {
  const { data, loading, error, reload } = useAsync(() => eventService.byAssociation(a.id, true), [a.id])
  const drafts = data?.filter((e) => e.status === 'pending') ?? []
  const rest = data?.filter((e) => e.status !== 'pending') ?? []
  return (
    <div className="flex flex-col gap-6">
      {a.status === 'approved' ? (
        <Link to="/events/new" className="self-start">
          <Button size="sm" icon={<Plus className="size-3.5" />}>
            Create event
          </Button>
        </Link>
      ) : (
        <p className="text-sm text-silver">Creating and publishing events is available while the organisation is verified.</p>
      )}
      {loading && <Skeleton className="h-32 rounded-card" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data?.length === 0 && <EmptyState title="No events yet" body="Save an event as a draft to preview it, then publish it directly — no platform approval is needed." />}
      {drafts.length > 0 && (
        <section>
          <H2>Drafts · {drafts.length}</H2>
          <div className="flex flex-col gap-3">
            {drafts.map((e) => (
              <Card key={e.id} className="p-4">
                <p className="truncate font-medium">{e.title}</p>
                <p className="mb-3 text-xs text-silver">{formatRange(e.starts_at, e.end_at)}</p>
                <DraftActions e={e} onChanged={reload} verified={a.status === 'approved'} />
              </Card>
            ))}
          </div>
        </section>
      )}
      {rest.length > 0 && (
        <section>
          <H2>Published & past</H2>
          <div className="flex flex-col gap-3">
            {rest.map((e) => (
              <Card key={e.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <Link to={`/events/${e.id}`} className="min-w-0">
                    <p className="truncate font-medium">{e.title}</p>
                    <p className="text-xs text-silver">{formatRange(e.starts_at, e.end_at)}</p>
                  </Link>
                  <EventStatus e={e} />
                </div>
                {e.status === 'rejected' && e.moderator_note && <p className="mt-2 text-xs text-silver">Removed by Kita Melayu: {e.moderator_note}</p>}
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs">
                  <span className="text-silver">
                    {e.confirmed_count}
                    {e.capacity ? `/${e.capacity}` : ''} confirmed · {e.waitlist_count} waiting
                  </span>
                  {e.status === 'approved' && (
                    <span className="ml-auto flex gap-4">
                      <Link to={`/events/${e.id}/edit`} className="text-gold">
                        Edit
                      </Link>
                      <Link to={`/events/${e.id}/manage`} className="text-gold">
                        Registrations & check-in
                      </Link>
                    </span>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function Ownership({ a }: { a: Association }) {
  const toast = useToast()
  const members = useAsync(() => associationService.members(a.id), [a.id])
  const offer = useAsync(() => associationService.transfer(a.id), [a.id])
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const candidates = (members.data ?? []).filter((x) => x.status === 'active' && x.role !== 'owner')
  const current = offer.data && new Date(offer.data.expires_at).getTime() > Date.now() ? offer.data : null
  const recipient = current && members.data?.find((x) => x.user_id === current.to_user)

  const run = async (fn: () => Promise<void>, msg: string) => {
    setBusy(true)
    try {
      await fn()
      toast(msg)
      offer.reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm leading-relaxed text-silver">
        Each organisation has exactly one owner. To hand over, offer ownership to an active member. Nothing changes until they accept; you then become President. Offers expire after 14 days and every transfer is recorded in the audit log.
      </p>
      {current ? (
        <Card gold className="p-5">
          <p className="text-sm font-medium">Offer pending</p>
          <p className="mt-1 text-xs text-silver">
            Offered to <span className="text-pearl">{recipient?.full_name ?? 'a member'}</span> {relative(current.created_at)} · expires {relative(current.expires_at)}
          </p>
          <Button size="sm" variant="ghost" className="mt-4 border border-gunmetal" loading={busy} onClick={() => run(() => associationService.cancelTransfer(a.id), 'Offer withdrawn')}>
            Withdraw offer
          </Button>
        </Card>
      ) : candidates.length === 0 ? (
        <EmptyState title="No eligible members" body="Ownership can only be offered to an active member of the organisation." />
      ) : (
        <div className="flex flex-col gap-4">
          <Select label="New owner" value={to} onChange={setTo} placeholder="Choose a member" options={candidates.map((c) => c.user_id)} labels={Object.fromEntries(candidates.map((c) => [c.user_id, `${c.full_name ?? 'Member'} · ${ROLE_LABEL[c.role]}`]))} />
          <Button className="self-start" disabled={!to} loading={busy} icon={<Crown className="size-4" />} onClick={() => run(() => associationService.offerTransfer(a.id, to), 'Ownership offered — awaiting acceptance')}>
            Offer ownership
          </Button>
        </div>
      )}
    </div>
  )
}

function Announcements({ a }: { a: Association }) {
  const { session } = useApp()
  const toast = useToast()
  const { data, loading, reload } = useAsync(() => associationService.announcements(a.id), [a.id])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [membersOnly, setMembersOnly] = useState(false)
  const [saving, setSaving] = useState(false)
  const post = async (e: FormEvent) => {
    e.preventDefault()
    if (title.trim().length < 3 || !body.trim()) return toast('Add a title and message')
    setSaving(true)
    try {
      await associationService.postAnnouncement(a.id, session!.user!.id, { title: title.trim(), body: body.trim(), members_only: membersOnly })
      setTitle('')
      setBody('')
      toast('Announcement posted')
      reload()
    } catch (err) {
      toast((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const remove = async (annId: string) => {
    try {
      await associationService.deleteAnnouncement(annId)
      reload()
    } catch (err) {
      toast((err as Error).message)
    }
  }
  return (
    <div className="flex flex-col gap-5">
      {a.status === 'approved' ? (
        <form onSubmit={post} className="flex flex-col gap-4">
          <Field label="Title" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />
          <TextArea label="Message" value={body} onChange={setBody} rows={4} />
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-silver">Members only</span>
            <Toggle label="Members only" checked={membersOnly} onChange={setMembersOnly} />
          </div>
          <Button type="submit" loading={saving} className="self-end" size="sm">
            Post announcement
          </Button>
        </form>
      ) : (
        <p className="text-sm text-silver">Announcements are available while the organisation is verified.</p>
      )}
      {loading && <Skeleton className="h-24 rounded-card" />}
      {data?.map((n) => (
        <Card key={n.id} className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium">{n.title}</p>
              <p className="text-[0.68rem] text-silver">
                {relative(n.created_at)}
                {n.members_only && ' · Members only'}
              </p>
            </div>
            <button aria-label="Delete announcement" onClick={() => remove(n.id)} className="grid size-8 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-pearl">
              <Trash2 className="size-3.5" />
            </button>
          </div>
          <p className="mt-2 whitespace-pre-line text-sm text-pearl/85">{n.body}</p>
        </Card>
      ))}
    </div>
  )
}
