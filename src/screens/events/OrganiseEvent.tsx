import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Building2, CalendarPlus, Info, LogIn, UserPlus, Users } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { useMyOrganisations } from '@/hooks/useMyOrganisations'
import { ROLE_LABEL } from '@/services/associations'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/primitives'
import { Sheet } from '@/components/ui/Sheet'
import { membershipLabel, OnboardingSteps, OrgStatusBadge } from '@/screens/associations/shared'

/**
 * "Organise an event" for everyone. Authorised organisers go straight to the
 * form; everyone else sees guidance based on their real organisation status.
 * The database still enforces every permission on submission.
 */
export function OrganiseEventButton({ block }: { block?: boolean }) {
  const { session, signOut } = useApp()
  const nav = useNavigate()
  const orgs = useMyOrganisations()
  const [open, setOpen] = useState(false)

  const click = () => {
    if (orgs.organiserOf.length) nav('/events/new')
    else setOpen(true)
  }
  const leaveGuest = () => void signOut().catch(() => {})
  const guest = session?.kind !== 'user'
  const close = () => setOpen(false)

  return (
    <>
      <Button size="sm" block={block} loading={!guest && orgs.loading} icon={<CalendarPlus className="size-3.5" />} onClick={click}>
        Organise an event
      </Button>
      <Sheet open={open} onClose={close} title="Organise an event">
        <div className="flex flex-col gap-5">
          <p className="text-sm leading-relaxed text-silver">Community events on Kita Melayu are hosted by verified organisations. Here is how to get started.</p>

          {guest ? (
            <>
              <OnboardingSteps className="sm:grid-cols-1" />
              <div className="grid grid-cols-2 gap-2">
                <Link to="/auth/login" onClick={leaveGuest}>
                  <Button block variant="outline" icon={<LogIn className="size-3.5" />}>
                    Sign in
                  </Button>
                </Link>
                <Link to="/auth/register" onClick={leaveGuest}>
                  <Button block icon={<UserPlus className="size-3.5" />}>
                    Create account
                  </Button>
                </Link>
              </div>
            </>
          ) : (
            <>
              {orgs.error && <p className="text-sm text-red-300 light:text-red-700">{orgs.error.message}</p>}

              {orgs.unverified.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-silver">Awaiting verification</h3>
                  {orgs.unverified.map(({ association: a, membership: m }) => (
                    <Link key={a.id} to={`/associations/${a.id}`} onClick={close}>
                      <Card className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <p className="font-medium">{a.name}</p>
                          <OrgStatusBadge status={a.status} />
                        </div>
                        <p className="mt-1 text-xs text-silver">{membershipLabel(m)}</p>
                        <p className="mt-2 text-xs leading-relaxed text-silver">
                          {a.status === 'pending' ? 'An administrator is reviewing this registration. You can create events as soon as it is verified.' : `Not verified${a.review_note ? `: ${a.review_note}` : '.'}`}
                        </p>
                      </Card>
                    </Link>
                  ))}
                </section>
              )}

              {orgs.withoutPermission.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-silver">Your organisations</h3>
                  {orgs.withoutPermission.map(({ association: a, membership: m }) => (
                    <Link key={a.id} to={`/associations/${a.id}`} onClick={close}>
                      <Card className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <p className="font-medium">{a.name}</p>
                          <OrgStatusBadge status={a.status} />
                        </div>
                        <p className="mt-1 text-xs text-silver">Your role here: {ROLE_LABEL[m.role]}</p>
                        <p className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-silver">
                          <Info className="mt-0.5 size-3.5 shrink-0 text-gold" />
                          To host events, ask this organisation’s owner, president or secretary to assign you the <span className="text-pearl">Event organiser</span> role from their organiser dashboard.
                        </p>
                      </Card>
                    </Link>
                  ))}
                </section>
              )}

              {orgs.requested.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-silver">Membership requests</h3>
                  {orgs.requested.map(({ association: a }) => (
                    <Link key={a.id} to={`/associations/${a.id}`} onClick={close}>
                      <Card className="flex items-center gap-3 p-4">
                        <Users className="size-4 shrink-0 text-gold" />
                        <p className="min-w-0 flex-1 text-sm">
                          Your request to join <span className="text-pearl">{a.name}</span> is awaiting approval by its managers.
                        </p>
                      </Card>
                    </Link>
                  ))}
                </section>
              )}

              {!orgs.loading && orgs.all.length === 0 && <OnboardingSteps className="sm:grid-cols-1" />}

              <div className="grid grid-cols-2 gap-2">
                <Link to="/associations/new" onClick={close}>
                  <Button block icon={<Building2 className="size-3.5" />}>
                    Register your organisation
                  </Button>
                </Link>
                <Link to="/associations" onClick={close}>
                  <Button block variant="outline" icon={<Users className="size-3.5" />}>
                    Join an existing organisation
                  </Button>
                </Link>
              </div>
            </>
          )}
        </div>
      </Sheet>
    </>
  )
}
