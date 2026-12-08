import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Bell, Bookmark, Building2, ChevronRight, GitFork, Globe, Heart, HelpCircle, KeyRound, LayoutDashboard, LogIn, LogOut, MapPin, Moon, Pencil, Plus, Settings, Shield, Ticket, UserPlus, UserRound } from 'lucide-react'
import { initialsOf, useApp } from '@/app/AppContext'
import { profileService, type ProfileStats } from '@/services/profile'
import { LOCALES } from '@/i18n/locales'
import { Songket, GoldRule } from '@/components/brand/Songket'
import { Page } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Avatar, Card, Skeleton, Verified } from '@/components/ui/primitives'
import { useMyOrganisations } from '@/hooks/useMyOrganisations'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { useSignOut } from '@/hooks/useSignOut'
import { canReviewJanazah, isAdmin, isStaff, platformRoleLabel } from '@/lib/roles'
import { membershipLabel, OrgStatusBadge } from '@/screens/associations/shared'

function Row({ icon, label, to, value, onClick, danger, disabled }: { icon: ReactNode; label: string; to?: string; value?: string; onClick?: () => void; danger?: boolean; disabled?: boolean }) {
  const inner = (
    <div className="flex h-14 items-center gap-4 px-5 transition-colors hover:bg-pearl/[0.02]">
      <span className={danger ? 'text-red-300 light:text-red-700' : 'text-gold'}>{icon}</span>
      <span className={`flex-1 text-[0.9rem] ${danger ? 'text-red-300 light:text-red-700' : 'text-pearl'}`}>{label}</span>
      {value && <span className="text-xs text-silver">{value}</span>}
      {!danger && <ChevronRight className="size-4 text-silver" />}
    </div>
  )
  if (to) return <Link to={to}>{inner}</Link>
  return (
    <button onClick={onClick} disabled={disabled} className="block w-full text-left disabled:opacity-50">
      {inner}
    </button>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">{title}</h2>
      <Card className="divide-y divide-gunmetal">{children}</Card>
    </section>
  )
}

export function Profile() {
  const { session, profile, avatarUrl, signOut, theme, locale } = useApp()
  const { signOut: logout, busy: signingOut } = useSignOut()
  const orgs = useMyOrganisations()
  const matrimony = useMyMatrimony().profile
  const user = session?.user
  const guest = session?.kind === 'guest'
  const roles = user?.roles
  const initials = initialsOf(user?.name)
  const ico = 'size-[1.1rem]'
  const [stats, setStats] = useState<ProfileStats | null>(null)

  useEffect(() => {
    if (!user) return
    profileService.stats(user.id).then(setStats).catch(() => setStats(null))
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const since = profile ? new Date(profile.created_at).getFullYear() : null
  const place = profile?.district

  const leaveGuest = () => void signOut().catch(() => {})

  return (
    <div className="pt-safe">
      <div className="relative overflow-hidden border-b border-gunmetal">
        <Link to="/account" aria-label="Account and settings" className="absolute right-4 top-4 z-10 grid size-10 place-items-center rounded-full border border-gunmetal bg-carbon/80 text-silver backdrop-blur hover:text-gold lg:hidden">
          <Settings className="size-4" />
        </Link>
        <Songket opacity={0.06} className="[mask-image:linear-gradient(to_bottom,black,transparent)]" />
        <div className="absolute left-1/2 top-0 h-48 w-80 -translate-x-1/2 rounded-full bg-gold/10 blur-3xl" />
        <Page className="relative flex flex-col items-center pb-8 pt-10 text-center lg:pt-14">
          <div className="relative">
            <span className="absolute -inset-2 rounded-full border border-gold/20" />
            <Avatar initials={initials} src={avatarUrl} size={96} gold />
          </div>
          <h1 className="mt-6 flex items-center gap-2 text-2xl font-semibold">
            {user?.name ?? 'Guest'} {user && user.role !== 'member' && <Verified />}
          </h1>
          {user && (
            <p className="mt-2 rounded-pill border hairline-gold px-3 py-1 text-[0.62rem] font-medium uppercase tracking-[0.16em] text-gold" title="Your role on the Kita Melayu platform">
              Platform role · {platformRoleLabel(user.roles)}
            </p>
          )}
          <p className="mt-1 flex items-center gap-1.5 text-sm text-silver">
            {guest ? (
              'Browsing public content'
            ) : (
              <>
                {place && <MapPin className="size-3.5" />}
                {[place, since && `Member since ${since}`].filter(Boolean).join(' · ') || user?.email}
              </>
            )}
          </p>
          {guest ? (
            <div className="mt-6 flex gap-2">
              <Link to="/auth/login" onClick={leaveGuest}>
                <Button variant="outline" icon={<LogIn className="size-4" />}>
                  Sign in
                </Button>
              </Link>
              <Link to="/auth/register" onClick={leaveGuest}>
                <Button icon={<UserPlus className="size-4" />}>Create account</Button>
              </Link>
            </div>
          ) : (
            <>
              <div className="mt-7 grid w-full max-w-sm grid-cols-3">
                {[
                  [stats?.posts, 'Posts'],
                  [stats?.events, 'Events'],
                  [stats?.family, 'Trees'],
                ].map(([n, l]) => (
                  <div key={l} className="border-r border-gunmetal last:border-0">
                    <p className="font-display text-xl font-semibold">{n ?? '–'}</p>
                    <p className="mt-0.5 text-[0.65rem] uppercase tracking-[0.18em] text-silver">{l}</p>
                  </div>
                ))}
              </div>
              <Link to="/profile/edit" className="mt-7">
                <Button variant="outline" size="sm" icon={<Pencil className="size-3.5" />}>
                  Edit profile
                </Button>
              </Link>
            </>
          )}
        </Page>
      </div>

      <Page className="flex flex-col gap-8 py-8 pb-12">
        {!guest && (
          <Group title="Your spaces">
            <Row icon={<UserRound className={ico} />} label="Community profile" to="/profile/edit" value={profile?.is_public === false ? 'Hidden' : 'Members'} />
            <Row
              icon={<Heart className={ico} />}
              label="Matrimonial profile"
              to={matrimony ? '/matches/profile' : '/matches'}
              value={!matrimony ? 'Not started' : matrimony.suspended_at ? 'Suspended' : matrimony.review_status === 'pending' ? 'Awaiting review' : matrimony.review_status === 'changes_requested' ? 'Changes requested' : matrimony.review_status === 'rejected' ? 'Not approved' : matrimony.status === 'draft' ? (matrimony.review_status === 'approved' ? 'Approved · not active' : 'Draft · private') : matrimony.status === 'paused' ? 'Paused' : matrimony.is_visible ? 'Visible to eligible members' : 'Hidden'}
            />
            {matrimony && <Row icon={<Bookmark className={ico} />} label="Saved matrimonial profiles" to="/matches?tab=saved" />}
            <Row icon={<GitFork className={ico} />} label="Family Roots" to="/roots" value={stats ? (stats.family ? `${stats.family} · private` : 'None yet') : 'Private'} />
            <Row icon={<UserPlus className={ico} />} label="Member connections" to="/connections" value={stats ? `${stats.connections}` : undefined} />
          </Group>
        )}
        {!guest && (
          <section id="organisations">
            <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Organisations & Events</h2>
            <Card className="divide-y divide-gunmetal">
              {orgs.loading && <Skeleton className="m-4 h-12" />}
              {orgs.all.map(({ association: a, membership: m }) => (
                <Link key={a.id} to={`/associations/${a.id}`} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-pearl/[0.02]">
                  <Building2 className={`${ico} shrink-0 text-gold`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.9rem]">{a.name}</p>
                    <p className="text-xs text-silver">{membershipLabel(m)}</p>
                  </div>
                  <OrgStatusBadge status={a.status} />
                </Link>
              ))}
              {!orgs.loading && orgs.all.length === 0 && <p className="px-5 py-4 text-sm text-silver">You are not part of any organisation yet.</p>}
              {orgs.dashboards.map(({ association: a }) => (
                <Row key={`d-${a.id}`} icon={<LayoutDashboard className={ico} />} label={orgs.dashboards.length > 1 ? `Organiser dashboard · ${a.name}` : 'Organiser dashboard'} to={`/associations/${a.id}/manage`} />
              ))}
              <Row icon={<Plus className={ico} />} label="Register an organisation" to="/associations/new" />
              <Row icon={<Building2 className={ico} />} label="Browse organisations" to="/associations" />
              <Row icon={<Ticket className={ico} />} label="My events & tickets" to="/events/mine" />
              <Row icon={<Bookmark className={ico} />} label="Saved events" to="/events/mine?tab=saved" />
            </Card>
            <p className="mt-2 px-1 text-[0.68rem] text-silver">Organisation roles apply only within that organisation and are separate from your platform role.</p>
          </section>
        )}
        {!guest && <Group title="Community tools">
          <Row icon={<UserRound className={ico} />} label="Community feed" to="/community" />
          <Row icon={<UserPlus className={ico} />} label="My groups" to="/groups" />
          <Row icon={<Bell className={ico} />} label="Janazah district alerts" to="/janazah/alerts" />
          {matrimony && <Row icon={<Heart className={ico} />} label="Introductions" to="/matches?tab=introductions" />}
          {matrimony && <Row icon={<Shield className={ico} />} label="Matrimony privacy" to="/matches/settings" />}
          <Row icon={<Heart className={ico} />} label="Matrimony family involvement" to="/matches/family" />
          <Row icon={<GitFork className={ico} />} label="Family invitations" to="/roots/invitations" />
          <Row icon={<GitFork className={ico} />} label="How are we related?" to="/roots/related" />
          <Row icon={<Shield className={ico} />} label="Family Roots privacy" to="/roots/privacy" />
          {orgs.dashboards.length>0&&<Row icon={<Ticket className={ico} />} label="Event drafts" to="/events/drafts" />}
        </Group>}
        {(isStaff(roles) || roles?.includes('verified_rep') || canReviewJanazah(roles)) && <Group title="Moderation & administration">
          {(isStaff(roles) || roles?.includes('verified_rep')) && <Row icon={<LayoutDashboard className={ico} />} label="Administration Centre" to="/admin" />}
          {canReviewJanazah(roles) && <Row icon={<Shield className={ico} />} label="Janazah moderation" to="/janazah/moderation" />}
          {isAdmin(roles) && <Row icon={<Building2 className={ico} />} label="Organisation verification" to="/associations/moderation" />}
          {isStaff(roles) && <><Row icon={<Heart className={ico} />} label="Matrimony moderation" to="/matches/moderation" /><Row icon={<GitFork className={ico} />} label="Family Roots reports" to="/roots/moderation" /><Row icon={<Shield className={ico} />} label="Community reports" to="/community/moderation" /></>}
        </Group>}
        <Group title="Preferences">
          <Row icon={<Settings className={ico} />} label="Settings" to="/account" />
          <Row icon={<Moon className={ico} />} label="Appearance" to="/settings/preferences" value={theme === 'dark' ? 'Obsidian' : 'Ivory'} />
          <Row icon={<Globe className={ico} />} label="Language" to="/settings/preferences" value={LOCALES.find((l) => l.code === locale)?.label} />
          {!guest && <Row icon={<Shield className={ico} />} label="Privacy & visibility" to="/settings/privacy" />}
          {!guest && <Row icon={<Bell className={ico} />} label="Notifications & Janazah alerts" to="/notifications" />}
        </Group>
        <Group title="Support">
          <Row icon={<HelpCircle className={ico} />} label="Help & support" to="/help" />
        </Group>
        {!guest && (
          <Group title="Account & security">
            <Row icon={<KeyRound className={ico} />} label="Account & security" to="/settings/security" />
            <Row icon={<LogOut className={ico} />} label={signingOut ? 'Signing out…' : 'Sign out'} onClick={logout} disabled={signingOut} />
          </Group>
        )}
        <div className="pt-4 text-center">
          <GoldRule className="mx-auto max-w-[10rem]" />
          <p className="mt-4 font-brand text-xs tracking-[0.3em] text-silver">KITA MELAYU</p>
          <p className="mt-1 text-[0.65rem] text-silver/70">Version 0.2</p>
        </div>
      </Page>
    </div>
  )
}
