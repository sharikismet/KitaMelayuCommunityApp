import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { Check, Pencil, Plus, ShieldAlert, Trash2, X } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { associationService, canManage, canOrganize, ROLE_LABEL, type AssocRole, type Association, type Membership } from '@/services/associations'
import { eventService } from '@/services/events'
import { useAsync } from '@/hooks/useAsync'
import { formatRange, relative } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Card, Chip, EmptyState, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { EventStatus } from '@/screens/events/shared'

type Tab = 'members' | 'events' | 'announcements'
const ROLES: AssocRole[] = ['owner', 'president', 'secretary', 'committee', 'organizer', 'member']

export function AssociationManage() {
  return (
    <GuestGate title="Organiser dashboard" body="Sign in to manage your association.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { id = '' } = useParams()
  const { session } = useApp()
  const uid = session?.user?.id ?? ''
  const [a, setA] = useState<Association | null>(null)
  const [m, setM] = useState<Membership | null | undefined>(undefined)
  const [tab, setTab] = useState<Tab>('members')

  useEffect(() => {
    Promise.all([associationService.get(id), associationService.membership(id, uid)]).then(([x, y]) => {
      setA(x)
      setM(y)
      if (y && !canManage(y.role)) setTab('events')
    })
  }, [id, uid])

  if (m === undefined)
    return (
      <>
        <PageHeader title="Organiser dashboard" />
        <Page className="py-6">
          <Skeleton className="h-64 rounded-card" />
        </Page>
      </>
    )
  if (!a || !m || m.status !== 'active' || !canOrganize(m.role))
    return (
      <>
        <PageHeader title="Organiser dashboard" />
        <Page className="py-10">
          <EmptyState icon={<ShieldAlert className="size-5" strokeWidth={1.5} />} title="Organisers only" body="The dashboard is available to this association’s owner, officers and event organisers." />
        </Page>
      </>
    )

  const manager = canManage(m.role)
  return (
    <>
      <PageHeader
        title={a.name}
        right={
          manager ? (
            <Link to={`/associations/${a.id}/edit`} aria-label="Edit profile" className="grid size-10 place-items-center rounded-full text-gold hover:bg-pearl/5">
              <Pencil className="size-4" />
            </Link>
          ) : undefined
        }
      />
      <Page className="py-6 pb-14">
        <p className="text-xs text-silver">
          Your role: <span className="text-gold">{ROLE_LABEL[m.role]}</span>
          {a.status !== 'approved' && ' · Awaiting verification — events and announcements open once verified.'}
        </p>
        <div className="mt-4 flex gap-2">
          {manager && (
            <Chip active={tab === 'members'} onClick={() => setTab('members')}>
              Members
            </Chip>
          )}
          <Chip active={tab === 'events'} onClick={() => setTab('events')}>
            Events
          </Chip>
          {manager && (
            <Chip active={tab === 'announcements'} onClick={() => setTab('announcements')}>
              Announcements
            </Chip>
          )}
        </div>
        <div className="mt-5">
          {tab === 'members' && manager && <Members a={a} myRole={m.role} />}
          {tab === 'events' && <Events a={a} />}
          {tab === 'announcements' && manager && <Announcements a={a} />}
        </div>
      </Page>
    </>
  )
}

function Members({ a, myRole }: { a: Association; myRole: AssocRole }) {
  const { session } = useApp()
  const toast = useToast()
  const uid = session?.user?.id
  const { data, loading, error, reload } = useAsync(() => associationService.members(a.id), [a.id])
  const senior = (r: AssocRole) => r === 'owner' || r === 'president' || r === 'secretary'
  const run = async (fn: () => Promise<void>, msg: string) => {
    try {
      await fn()
      toast(msg)
      reload()
    } catch (e) {
      toast((e as Error).message)
    }
  }
  const pending = data?.filter((x) => x.status === 'pending') ?? []
  const active = data?.filter((x) => x.status === 'active') ?? []

  return (
    <div className="flex flex-col gap-6">
      {loading && <Skeleton className="h-40 rounded-card" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {pending.length > 0 && (
        <section>
          <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Membership requests</h2>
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
        </section>
      )}
      {data && (
        <section>
          <h2 className="mb-3 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Members · {active.length}</h2>
          <Card className="divide-y divide-gunmetal">
            {active.map((x) => {
              const editable = x.user_id !== uid && (myRole === 'owner' || !senior(x.role))
              return (
                <div key={x.user_id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">
                      {x.full_name ?? 'Member'} {x.user_id === uid && <span className="text-xs text-silver">(you)</span>}
                    </p>
                    <p className="text-[0.68rem] text-silver">{x.show_on_profile ? 'Listed publicly' : 'Not listed publicly'}</p>
                  </div>
                  {editable ? (
                    <>
                      <select
                        aria-label={`Role for ${x.full_name ?? 'member'}`}
                        value={x.role}
                        onChange={(e) => run(() => associationService.setRole(a.id, x.user_id, e.target.value as AssocRole), 'Role updated')}
                        className="h-9 rounded-pill border border-gunmetal bg-graphite px-3 text-xs text-pearl outline-none focus:border-gold/50"
                      >
                        {ROLES.filter((r) => myRole === 'owner' || !senior(r)).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                      {x.role !== 'owner' && (
                        <button aria-label="Remove member" onClick={() => run(() => associationService.removeMember(a.id, x.user_id), 'Member removed')} className="grid size-9 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-pearl">
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-gold">{ROLE_LABEL[x.role]}</span>
                  )}
                </div>
              )
            })}
          </Card>
          <p className="mt-3 text-xs text-silver">Only the owner can appoint presidents, secretaries or co-owners. Members choose for themselves whether they appear on the public committee list.</p>
        </section>
      )}
    </div>
  )
}

function Events({ a }: { a: Association }) {
  const { data, loading, error, reload } = useAsync(() => eventService.byAssociation(a.id, true), [a.id])
  return (
    <div className="flex flex-col gap-3">
      {a.status === 'approved' && (
        <Link to="/events/new" className="self-start">
          <Button size="sm" icon={<Plus className="size-3.5" />}>
            Create event
          </Button>
        </Link>
      )}
      {loading && <Skeleton className="h-32 rounded-card" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data?.length === 0 && <EmptyState title="No events yet" body="Events you create are reviewed by a moderator before publishing." />}
      {data?.map((e) => (
        <Card key={e.id} className="p-4">
          <div className="flex items-start justify-between gap-3">
            <Link to={`/events/${e.id}`} className="min-w-0">
              <p className="truncate font-medium">{e.title}</p>
              <p className="text-xs text-silver">{formatRange(e.starts_at, e.end_at)}</p>
            </Link>
            <EventStatus e={e} />
          </div>
          {e.status === 'rejected' && e.moderator_note && <p className="mt-2 text-xs text-silver">Moderator: {e.moderator_note}</p>}
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="text-silver">
              {e.confirmed_count}
              {e.capacity ? `/${e.capacity}` : ''} confirmed · {e.waitlist_count} waiting
            </span>
            {e.status === 'approved' && (
              <Link to={`/events/${e.id}/manage`} className="ml-auto text-gold">
                Attendance & check-in
              </Link>
            )}
          </div>
        </Card>
      ))}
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
        <p className="text-sm text-silver">Announcements open once the association is verified.</p>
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
