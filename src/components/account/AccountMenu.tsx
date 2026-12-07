import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { Bell, BellRing, Bookmark, Building2, ChevronRight, ClipboardCheck, Flag, Heart, HeartHandshake, HelpCircle, KeyRound, LayoutDashboard, LogIn, LogOut, MessageCircle, Moon, Pencil, Plus, Settings, Shield, ShieldCheck, Ticket, UserPlus, UserRound, Users, GitFork, Inbox, HardDrive } from 'lucide-react'
import { initialsOf, useApp } from '@/app/AppContext'
import { useNotifications } from '@/app/Notifications'
import { useMyOrganisations } from '@/hooks/useMyOrganisations'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { useSignOut } from '@/hooks/useSignOut'
import { canReviewJanazah, isAdmin, isStaff, platformRoleLabel } from '@/lib/roles'
import { LOCALES } from '@/i18n/locales'
import { Avatar } from '@/components/ui/primitives'
import { cn } from '@/lib/asset'

type Item = { label: string; to?: string; icon: ReactNode; value?: string; onClick?: () => void; busy?: boolean; onLeaveGuest?: boolean }
type Group = { title: string; items: Item[] }

const ico = 'size-4'

/** All account destinations, built from real routes and the member's actual permissions. */
function useAccountGroups(): { groups: Group[]; signOutItem: Item | null } {
  const { session, theme, locale } = useApp()
  const { unread, unreadMessages } = useNotifications()
  const orgs = useMyOrganisations()
  const matrimony = useMyMatrimony()
  const { signOut, busy } = useSignOut()
  const roles = session?.user?.roles

  if (session?.kind !== 'user') {
    return {
      signOutItem: null,
      groups: [
        {
          title: 'Account',
          items: [
            { label: 'Sign in', to: '/auth/login', icon: <LogIn className={ico} />, onLeaveGuest: true },
            { label: 'Create account', to: '/auth/register', icon: <UserPlus className={ico} />, onLeaveGuest: true },
          ],
        },
        { title: 'Settings', items: [{ label: 'Appearance & language', to: '/settings/preferences', icon: <Moon className={ico} />, value: theme === 'dark' ? 'Obsidian' : 'Ivory' }] },
        { title: 'Support', items: [{ label: 'Help & support', to: '/help', icon: <HelpCircle className={ico} /> }] },
      ],
    }
  }

  const dashboards: Item[] = orgs.dashboards.slice(0, 3).map((m) => ({
    label: orgs.dashboards.length > 1 ? `Dashboard · ${m.association.name}` : 'Organisation dashboard',
    to: `/associations/${m.association.id}/manage`,
    icon: <LayoutDashboard className={ico} />,
  }))
  if (orgs.dashboards.length) dashboards.push({ label: 'Event drafts', to: '/events/drafts', icon: <ClipboardCheck className={ico} /> })
  const m = matrimony.profile
  const moderation: Item[] = [
    ...(isStaff(roles) || roles?.includes('verified_rep') ? [{ label: 'Administration Centre', to: '/admin', icon: <LayoutDashboard className={ico} /> }] : []),
    ...(canReviewJanazah(roles) ? [{ label: 'Janazah moderation', to: '/janazah/moderation', icon: <ShieldCheck className={ico} /> }] : []),
    ...(isAdmin(roles) ? [{ label: 'Organisation verification', to: '/associations/moderation', icon: <Building2 className={ico} /> }] : []),
    // Platform roles only: organisation officers never receive matrimonial moderation access.
    ...(isStaff(roles) ? [{ label: 'Matrimony moderation', to: '/matches/moderation', icon: <HeartHandshake className={ico} /> }] : []),
    ...(isStaff(roles) ? [{ label: 'Kita Roots reports', to: '/roots/moderation', icon: <GitFork className={ico} /> }] : []),
    ...(isStaff(roles) ? [{ label: 'Community reports', to: '/community/moderation', icon: <Flag className={ico} /> }] : []),
  ]

  return {
    signOutItem: { label: 'Sign out', icon: <LogOut className={ico} />, onClick: () => void signOut(), busy },
    groups: [
      {
        title: 'Profile',
        items: [
          { label: 'My profile', to: '/profile', icon: <UserRound className={ico} /> },
          { label: 'Edit profile', to: '/profile/edit', icon: <Pencil className={ico} /> },
        ],
      },
      {
        title: 'Community',
        items: [
          { label: 'Community feed', to: '/community', icon: <Users className={ico} /> },
          { label: 'My groups', to: '/groups', icon: <Users className={ico} /> },
          { label: 'Member connections', to: '/connections', icon: <UserPlus className={ico} /> },
          { label: 'Community messages', to: '/messages', icon: <MessageCircle className={ico} /> },
        ],
      },
      {
        title: 'Organisations & events',
        items: [
          { label: 'My organisations', to: '/associations', icon: <Building2 className={ico} />, value: orgs.all.length ? String(orgs.all.length) : undefined },
          { label: 'Register an organisation', to: '/associations/new', icon: <Plus className={ico} /> },
          ...dashboards,
          { label: 'My events & tickets', to: '/events/mine', icon: <Ticket className={ico} /> },
          { label: 'Saved events', to: '/events/mine?tab=saved', icon: <Bookmark className={ico} /> },
        ],
      },
      {
        title: 'Kita Matrimony',
        items: m
          ? [
              { label: 'Matrimonial profile', to: '/matches', icon: <Heart className={ico} />, value: m.suspended_at ? 'Suspended' : m.review_status === 'pending' ? 'In review' : m.review_status === 'changes_requested' ? 'Changes requested' : m.review_status === 'rejected' ? 'Not approved' : m.status === 'draft' ? (m.review_status === 'approved' ? 'Approved' : 'Draft') : m.status === 'paused' ? 'Paused' : m.is_visible ? 'Visible' : 'Hidden' },
              { label: 'Introductions', to: '/matches?tab=introductions', icon: <HeartHandshake className={ico} /> },
              { label: 'Messages', to: '/messages', icon: <MessageCircle className={ico} />, value: unreadMessages ? `${unreadMessages} unread` : undefined },
              { label: 'Saved profiles', to: '/matches?tab=saved', icon: <Bookmark className={ico} /> },
              { label: 'Matrimony privacy', to: '/matches/settings', icon: <Shield className={ico} /> },
              { label: 'Family involvement', to: '/matches/family', icon: <Users className={ico} /> },
            ]
          : [
              { label: 'Kita Matrimony', to: '/matches', icon: <Heart className={ico} />, value: 'Not started' },
              { label: 'Family invitations', to: '/matches/family', icon: <Users className={ico} /> },
            ],
      },
      {
        title: 'Kita Roots',
        items: [
          { label: 'My family trees', to: '/roots', icon: <GitFork className={ico} /> },
          { label: 'Family invitations', to: '/roots/invitations', icon: <Inbox className={ico} /> },
          { label: 'How are we related?', to: '/roots/related', icon: <Users className={ico} /> },
          { label: 'Kita Roots privacy', to: '/roots/privacy', icon: <Shield className={ico} /> },
        ],
      },
      {
        title: 'Notifications',
        items: [
          { label: 'Notification inbox', to: '/notifications', icon: <Bell className={ico} />, value: unread ? `${unread} new` : undefined },
          { label: 'Janazah district alerts', to: '/janazah/alerts', icon: <BellRing className={ico} /> },
        ],
      },
      {
        title: 'Settings',
        items: [
          { label: 'Privacy & visibility', to: '/settings/privacy', icon: <Shield className={ico} /> },
          { label: 'My storage', to: '/settings/storage', icon: <HardDrive className={ico} /> },
          { label: 'Account & security', to: '/settings/security', icon: <KeyRound className={ico} /> },
          { label: 'Appearance & language', to: '/settings/preferences', icon: <Moon className={ico} />, value: `${theme === 'dark' ? 'Obsidian' : 'Ivory'} · ${LOCALES.find((l) => l.code === locale)?.label}` },
        ],
      },
      ...(moderation.length ? [{ title: 'Moderation', items: moderation }] : []),
      { title: 'Support', items: [{ label: 'Help & support', to: '/help', icon: <HelpCircle className={ico} /> }] },
    ],
  }
}

function AccountHeader({ onNavigate }: { onNavigate?: () => void }) {
  const { session, avatarUrl } = useApp()
  const user = session?.user
  return (
    <Link to="/profile" onClick={onNavigate} role="menuitem" className="flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-pearl/[0.04]">
      <Avatar initials={initialsOf(user?.name)} src={avatarUrl} size={44} gold />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-pearl">{user?.name ?? 'Guest'}</p>
        <p className="truncate text-xs text-silver">{user ? platformRoleLabel(user.roles) : 'Browsing public content'}</p>
      </div>
      <ChevronRight className="size-4 text-silver" />
    </Link>
  )
}

/** The account destinations as a list; used by the desktop popover and the mobile hub. */
export function AccountMenuList({ onNavigate, variant = 'popover' }: { onNavigate?: () => void; variant?: 'popover' | 'page' }) {
  const { groups, signOutItem } = useAccountGroups()
  const { signOut } = useApp()
  const page = variant === 'page'
  const row = cn('flex w-full items-center gap-3 rounded-xl px-3 text-left text-pearl transition-colors hover:bg-pearl/[0.04] focus-visible:bg-pearl/[0.06]', page ? 'h-14 text-[0.92rem]' : 'h-10 text-[0.84rem]')

  return (
    <div className="flex flex-col gap-4">
      <AccountHeader onNavigate={onNavigate} />
      {groups.map((g) => (
        <div key={g.title} role="group" aria-label={g.title}>
          <p className="mb-1 px-3 text-[0.6rem] font-semibold uppercase tracking-[0.22em] text-silver">{g.title}</p>
          <div className={cn(page && 'rounded-card border border-gunmetal bg-carbon p-1')}>
            {g.items.map((it) => (
              <Link
                key={it.label}
                to={it.to!}
                role="menuitem"
                className={row}
                onClick={() => {
                  if (it.onLeaveGuest) void signOut().catch(() => {})
                  onNavigate?.()
                }}
              >
                <span className="text-gold">{it.icon}</span>
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                {it.value && <span className="max-w-[45%] truncate text-[0.7rem] text-silver">{it.value}</span>}
              </Link>
            ))}
          </div>
        </div>
      ))}
      {signOutItem && (
        <div className="border-t border-gunmetal pt-3">
          <button type="button" role="menuitem" onClick={signOutItem.onClick} disabled={signOutItem.busy} className={cn(row, 'disabled:opacity-50', page && 'rounded-card border border-gunmetal bg-carbon')}>
            <span className="text-gold">{signOutItem.icon}</span>
            <span className="flex-1">{signOutItem.busy ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      )}
    </div>
  )
}

/** Desktop gear button + popover anchored above the sidebar account card. */
export function AccountPopover() {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const location = useLocation()
  const id = useId()

  const close = (focusTrigger = false) => {
    setOpen(false)
    if (focusTrigger) trigger.current?.focus()
  }

  // Close on navigation.
  useEffect(() => {
    setOpen(false)
  }, [location.pathname, location.search])

  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const onDown = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      close(true)
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])
    const i = items.indexOf(document.activeElement as HTMLElement)
    e.preventDefault()
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label="Account and settings"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={cn('grid size-9 place-items-center rounded-full transition-colors hover:bg-pearl/5 hover:text-gold', open ? 'text-gold' : 'text-silver')}
      >
        <Settings className="size-4" />
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          role="menu"
          aria-label="Account"
          onKeyDown={onKey}
          onBlur={(e) => {
            if (!panel.current?.contains(e.relatedTarget as Node) && e.relatedTarget !== trigger.current && e.relatedTarget) setOpen(false)
          }}
          className="absolute bottom-full left-0 z-50 mb-3 max-h-[calc(100dvh-7rem)] w-[20rem] animate-fade-up overflow-y-auto rounded-card border hairline-gold bg-graphite/95 p-3 shadow-lux backdrop-blur-2xl"
        >
          <AccountMenuList onNavigate={() => setOpen(false)} />
        </div>
      )}
    </>
  )
}
