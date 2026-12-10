import { useRef } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigation } from 'react-router'
import { CloudOff } from 'lucide-react'
import { initialsOf, useApp } from '@/app/AppContext'
import { Logo, Wordmark } from '@/components/brand/Logo'
import { Songket } from '@/components/brand/Songket'
import { Avatar } from '@/components/ui/primitives'
import { useOnline } from '@/hooks/useOnline'
import { cn } from '@/lib/asset'
import { NAV } from './nav'
import { AccountPopover } from '@/components/account/AccountMenu'
import { platformRoleLabel } from '@/lib/roles'
import { useNotifications } from '@/app/Notifications'

export function AppShell() {
  const { t, session, avatarUrl } = useApp()
  const location = useLocation()
  const navigation = useNavigation()
  const mainRef = useRef<HTMLElement>(null)
  const online = useOnline()
  const { unreadMessages } = useNotifications()
  const badge = (to: string) => (to === '/messages' && unreadMessages > 0 ? (unreadMessages > 99 ? '99+' : String(unreadMessages)) : null)
  const name = session?.user?.name ?? 'Guest'
  const initials = initialsOf(session?.user?.name)
  // Detail routes hide the tab bar for an immersive, native feel.
  const immersive = /^\/messages\/.+/.test(location.pathname)

  return (
    <div className="min-h-dvh bg-obsidian lg:flex">
      <button type="button" onClick={()=>mainRef.current?.focus()} className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-gold focus:px-4 focus:py-3 focus:text-on-gold">Skip to main content</button>
      {/* Desktop sidebar */}
      <aside className="sticky top-0 z-30 hidden h-dvh w-72 shrink-0 flex-col border-r border-gunmetal bg-carbon/60 px-6 py-8 lg:flex">
        <div className="relative mb-12 flex items-center gap-3">
          <Logo size={40} />
          <Wordmark />
        </div>
        <nav className="flex flex-col gap-1" aria-label="Primary">
          {NAV.map(({ to, key, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                cn(
                  'group relative flex h-12 items-center gap-4 rounded-2xl px-4 text-[0.9rem] font-medium transition-all duration-300',
                  isActive ? 'bg-gold/[0.07] text-gold' : 'text-silver hover:bg-pearl/[0.03] hover:text-pearl',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span className={cn('absolute left-0 h-5 w-[2px] rounded-full bg-gold transition-opacity', isActive ? 'opacity-100' : 'opacity-0')} />
                  <Icon className="size-[1.15rem]" strokeWidth={isActive ? 1.9 : 1.5} />
                  <span className="font-display">{t(key)}</span>
                  {badge(to) && (
                    <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1.5 text-[0.62rem] font-semibold text-on-gold" aria-label={`${unreadMessages} unread messages`}>
                      {badge(to)}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="relative mt-auto rounded-card border border-gunmetal p-3">
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-card" aria-hidden>
            <Songket opacity={0.06} />
          </div>
          <div className="relative flex items-center gap-1">
            <Link
              to="/profile"
              aria-label={session?.user ? `Your profile: ${name}` : 'Your profile'}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-1 transition-colors hover:bg-pearl/[0.04]"
            >
              <Avatar initials={initials} src={avatarUrl} size={40} gold />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-pearl">{name}</p>
                <p className="truncate text-xs text-silver">{session?.user ? platformRoleLabel(session.user.roles) : 'Browsing as guest'}</p>
              </div>
            </Link>
            <AccountPopover />
          </div>
        </div>
      </aside>

      <main ref={mainRef} tabIndex={-1} aria-label="Main content" className={cn('relative min-w-0 flex-1', !immersive && 'pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0')}>
        {!online && (
          <div className="sticky top-0 z-40 flex items-center justify-center gap-2 bg-graphite py-2 pt-safe text-xs text-silver">
            <CloudOff className="size-3.5 text-gold" /> Offline — some features may be unavailable
          </div>
        )}
        {navigation.state !== 'idle' && <div role="status" className="sticky top-0 z-30 border-b border-gunmetal bg-carbon px-4 py-2 text-center text-xs text-gold">Loading page…</div>}
        <div key={location.pathname} className="animate-page">
          <Outlet />
        </div>
      </main>

      {/* Mobile / tablet bottom navigation */}
      {!immersive && (
        <nav
          aria-label="Primary"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-gunmetal/80 bg-glass pb-safe backdrop-blur-2xl lg:hidden"
        >
          <div className="mx-auto grid h-[4.5rem] max-w-xl grid-cols-5 items-stretch gap-1 px-2 py-1.5">
            {NAV.map(({ to, key, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === '/'} className={({isActive})=>cn('relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl focus-visible:outline-2 focus-visible:outline-gold transition-colors',isActive?'bg-gold/[0.08]':'hover:bg-pearl/[0.03]')}>
                {({ isActive }) => (
                  <>
                    <span className={cn('absolute top-1 h-[2px] w-5 rounded-full bg-gold transition-all duration-500 ease-lux', isActive ? 'opacity-100' : 'w-0 opacity-0')} />
                    <span className="relative">
                      <Icon className={cn('size-[1.35rem] transition-colors duration-200', isActive ? 'text-gold' : 'text-silver')} strokeWidth={isActive ? 1.9 : 1.5} />
                      {badge(to) && (
                        <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-gold px-1 text-[0.6rem] font-semibold text-on-gold" aria-label={`${unreadMessages} unread messages`}>
                          {badge(to)}
                        </span>
                      )}
                    </span>
                    <span className={cn('max-w-full truncate px-0.5 text-[0.70rem] font-medium tracking-normal transition-colors duration-300', isActive ? 'text-gold' : 'text-silver')}>{t(key)}</span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  )
}
