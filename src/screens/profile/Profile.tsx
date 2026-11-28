import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { ChevronRight, GitFork, Globe, Heart, LogOut, Moon, Pencil, Shield, Trash2, UserRound, Bookmark, HelpCircle, MapPin } from 'lucide-react'
import { initialsOf, useApp } from '@/app/AppContext'
import { profileService, type ProfileStats } from '@/services/profile'
import { LOCALES } from '@/i18n/locales'
import { Songket, GoldRule } from '@/components/brand/Songket'
import { Page } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Avatar, Card, Verified } from '@/components/ui/primitives'

function Row({ icon, label, to, value, onClick, danger }: { icon: ReactNode; label: string; to?: string; value?: string; onClick?: () => void; danger?: boolean }) {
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
    <button onClick={onClick} className="block w-full text-left">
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
  const nav = useNavigate()
  const user = session?.user
  const guest = session?.kind === 'guest'
  const initials = initialsOf(user?.name)
  const ico = 'size-[1.1rem]'
  const [stats, setStats] = useState<ProfileStats | null>(null)

  useEffect(() => {
    if (!user) return
    profileService.stats(user.id).then(setStats).catch(() => setStats(null))
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const since = profile ? new Date(profile.created_at).getFullYear() : null
  const place = profile?.district

  const logout = async () => {
    await signOut()
    nav('/auth/login', { replace: true })
  }

  return (
    <div className="pt-safe">
      <div className="relative overflow-hidden border-b border-gunmetal">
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
            <Button className="mt-6" onClick={logout}>
              Sign in or join
            </Button>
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
            <Row icon={<Heart className={ico} />} label="Matrimonial profile" to="/matches" value="Private" />
            <Row icon={<GitFork className={ico} />} label="Family tree" to="/module/family-tree" value="Private" />
            <Row icon={<Bookmark className={ico} />} label="Saved items" to="/module/groups" />
          </Group>
        )}
        <Group title="Preferences">
          <Row icon={<Moon className={ico} />} label="Appearance" to="/settings/preferences" value={theme === 'dark' ? 'Obsidian' : 'Ivory'} />
          <Row icon={<Globe className={ico} />} label="Language" to="/settings/preferences" value={LOCALES.find((l) => l.code === locale)?.label} />
          {!guest && <Row icon={<Shield className={ico} />} label="Privacy & visibility" to="/settings/privacy" />}
        </Group>
        <Group title="Support">
          <Row icon={<HelpCircle className={ico} />} label="Help & community guidelines" to="/module/sahabat" />
        </Group>
        {!guest && (
          <Group title="Account">
            <Row icon={<LogOut className={ico} />} label="Sign out" onClick={logout} />
            <Row icon={<Trash2 className={ico} />} label="Delete account" to="/settings/account" />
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
