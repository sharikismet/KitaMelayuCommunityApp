import { Link } from 'react-router'
import { Bell, ChevronRight, Clock, Heart, Landmark, MapPin, ShieldCheck, Store } from 'lucide-react'
import { initialsOf, useApp } from '@/app/AppContext'
import { useAsync } from '@/hooks/useAsync'
import { QUICK_ACCESS, moduleHref } from '@/data/modules'
import { useNotifications } from '@/app/Notifications'
import { janazahService } from '@/services/janazah'
import { formatDate } from '@/lib/colombo'
import { InnaLillah, prayerLine } from '@/screens/janazah/shared'
import { eventService } from '@/services/events'
import { associationService } from '@/services/associations'
import { useMedia } from '@/hooks/useMedia'
import { EventCard } from '@/screens/events/shared'
import { AssocLogo } from '@/screens/associations/shared'
import { Songket } from '@/components/brand/Songket'
import { Logo, Wordmark } from '@/components/brand/Logo'
import { Avatar, Card, ErrorState, Eyebrow, SectionHeader, Skeleton, Verified } from '@/components/ui/primitives'
import { asset } from '@/lib/asset'
import { HomeFeed } from '@/screens/community/Feed'
import { adminService } from '@/services/admin'
import { communityServices } from '@/services/communityServices'

export function Home() {
  const { t, session, avatarUrl } = useApp()
  const { unread } = useNotifications()
  const first = session?.user?.name.split(' ')[0]
  const initials = initialsOf(session?.user?.name)

  return (
    <div className="mx-auto w-full max-w-5xl">
      {/* Header */}
      <header className="px-5 pb-2 pt-safe lg:px-10 lg:pt-10">
        <div className="flex items-center justify-between gap-2 pt-5 lg:pt-0">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 lg:hidden">
            <Logo size={36} className="shrink-0" />
            <Wordmark tagline={false} className="min-w-0" />
          </div>
          <div className="hidden flex-1 lg:block"><Eyebrow>Community home</Eyebrow></div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/notifications"
              aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
              className="relative grid size-11 place-items-center rounded-full border border-gunmetal bg-carbon text-pearl transition-all duration-300 hover:border-gold/40 active:scale-95"
            >
              <Bell className="size-[1.1rem]" strokeWidth={1.6} />
              {unread > 0 && <span className="absolute right-2.5 top-2.5 size-2 rounded-full bg-gold ring-2 ring-carbon" />}
            </Link>
            <Link to="/profile" aria-label="Profile">
              <Avatar initials={initials} src={avatarUrl} size={44} gold />
            </Link>
          </div>
        </div>
        <div className="mt-6 animate-fade-up">
          <p className="font-arabic text-lg text-gold text-left" lang="ar" dir="rtl">
            السلام عليكم
          </p>
          <h1 className="mt-1 break-words text-[1.75rem] font-semibold leading-tight sm:text-[2rem] lg:text-[2.4rem]">
            {t('home.greeting')}
            {first ? (
              <>
                ,<br className="sm:hidden" /> <span className="text-gold-gradient">{first}</span>
              </>
            ) : null}
          </h1>
          <p className="mt-2 text-sm text-silver">Uniting all Sri Lankan Malays</p>
        </div>
      </header>

      <div className="flex flex-col gap-7 pb-8 pt-5 lg:gap-10">
        <AnnouncementBanner />

        <section className="px-5 lg:px-10">
          <SectionHeader title={t('home.quick')} to="/explore" />
          <div className="grid grid-cols-3 gap-2.5 min-[360px]:grid-cols-4 sm:gap-4">
            {QUICK_ACCESS.map(({ slug, short, icon: Icon, ...m }) => (
              <Link
                key={slug}
                to={moduleHref({ slug, short, icon: Icon, ...m })}
                className="group flex min-h-24 min-w-0 flex-col items-center justify-center gap-2 rounded-card border border-gunmetal bg-carbon px-1.5 py-3 transition-colors duration-200 ease-lux hover:-translate-y-0.5 hover:border-gold/40 active:scale-95"
              >
                <span className="grid size-10 place-items-center rounded-xl bg-gold/10"><Icon className="size-[1.35rem] text-gold" strokeWidth={1.6} /></span>
                <span className="break-words text-center text-[0.73rem] font-medium leading-tight text-pearl group-hover:text-pearl sm:text-xs">{short}</span>
              </Link>
            ))}
          </div>
        </section>

        <ForeverCard />
        <JanazahSection />
        <EventsSection />
        <AssociationsSection />
        <FeedSection />
        <BusinessesSection />
        <HeritageSection />
      </div>
    </div>
  )
}

function AnnouncementBanner() {
  const { data, loading } = useAsync(adminService.activeAnnouncements)
  const a = data?.[0]
  if (!loading && !a) return null
  return (
    <section className="px-5 lg:px-10">
      {loading || !a ? (
        <Skeleton className="h-44 rounded-card" />
      ) : (
        <Card gold className="min-h-44 p-6">
          <img src={asset('images/songket.jpg')} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
          <div className="absolute inset-0 bg-gradient-to-r from-carbon via-carbon/85 to-carbon/20" />
          <div className="relative max-w-sm">
            <Eyebrow>{a.kind === 'important' ? 'Important community notice' : a.kind === 'maintenance' ? 'Platform maintenance' : 'Community notice'}</Eyebrow>
            <h2 className="mt-3 font-brand text-xl leading-snug tracking-wide text-pearl">{a.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-silver">{a.body}</p>
          </div>
        </Card>
      )}
    </section>
  )
}

function ForeverCard() {
  const { t } = useApp()
  return (
    <section className="px-5 lg:px-10">
      <Link to="/matches" className="group block">
        <div className="relative overflow-hidden rounded-card border hairline-gold bg-gradient-to-br from-graphite via-carbon to-obsidian p-5 sm:p-7 shadow-gold transition-transform duration-500 ease-lux group-active:scale-[0.99]">
          <Songket opacity={0.06} className="[mask-image:linear-gradient(to_left,black,transparent_70%)]" />
          <div className="absolute -right-10 -top-10 size-48 rounded-full bg-gold/10 blur-3xl" />
          <div className="relative flex items-center gap-6">
            <div className="flex-1">
              <Eyebrow>Matrimony</Eyebrow>
              <h2 className="mt-3 font-brand text-[1.5rem] leading-tight sm:text-[1.65rem] tracking-wide text-pearl">{t('home.forever')}</h2>
              <p className="mt-3 max-w-xs text-sm leading-relaxed text-silver">Dignified, marriage-minded introductions — private by default, with your family by your side.</p>
              <span className="mt-6 inline-flex h-10 items-center gap-2 rounded-pill border border-gold/50 px-5 text-[0.8rem] font-semibold text-gold transition-colors group-hover:bg-gold/10">
                Begin your journey <ChevronRight className="size-4" />
              </span>
            </div>
            <div className="relative hidden size-28 shrink-0 place-items-center sm:grid">
              <span className="absolute inset-0 rounded-full border border-gold/30" />
              <span className="absolute inset-3 rounded-full border border-gold/15" />
              <Heart className="size-8 text-gold" strokeWidth={1.2} />
            </div>
          </div>
        </div>
      </Link>
    </section>
  )
}

function JanazahSection() {
  const { t } = useApp()
  const { data, loading, error, reload } = useAsync(() => janazahService.latest(3))
  return (
    <section className="px-5 lg:px-10">
      <SectionHeader title={t('home.janazah')} to="/janazah" />
      <Card className="divide-y divide-gunmetal">
        <div className="flex items-center justify-between px-5 py-3.5">
          <InnaLillah />
          <span className="flex items-center gap-1 text-[0.65rem] uppercase tracking-[0.16em] text-silver">
            <ShieldCheck className="size-3.5 text-gold" /> Verified
          </span>
        </div>
        {loading &&
          [0, 1].map((i) => (
            <div key={i} className="space-y-2.5 px-5 py-5">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data && data.length === 0 && (
          <div className="px-5 py-8 text-center">
            <p className="text-sm text-pearl">No announcements at this time</p>
            <p className="mt-1 text-xs leading-relaxed text-silver">Verified Janazah announcements will appear here as soon as they are published.</p>
            <Link to="/janazah" className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-gold">
              Open Janazah <ChevronRight className="size-3.5" />
            </Link>
          </div>
        )}
        {data?.map((j) => (
          <Link key={j.id} to={`/janazah/${j.id}`} className="block px-5 py-5 transition-colors hover:bg-pearl/[0.02]">
            <p className="font-display text-[0.98rem] font-medium text-pearl">{j.deceased_name}</p>
            <p className="mt-0.5 text-xs text-silver">
              {[j.age ? `Aged ${j.age}` : null, j.district, `Returned to Allah on ${formatDate(j.date_of_death, 'short')}`].filter(Boolean).join(' · ')}
            </p>
            <div className="mt-3 flex flex-col gap-1.5 text-[0.8rem] text-silver">
              <span className="flex items-start gap-2">
                <Clock className="mt-0.5 size-3.5 shrink-0 text-gold" strokeWidth={1.6} /> Janazah prayer · {prayerLine(j)}
              </span>
              {j.mosque && (
                <span className="flex items-start gap-2">
                  <MapPin className="mt-0.5 size-3.5 shrink-0 text-gold" strokeWidth={1.6} /> {j.mosque}
                </span>
              )}
            </div>
          </Link>
        ))}
      </Card>
    </section>
  )
}

function EventsSection() {
  const { t } = useApp()
  const { data, loading, error, reload } = useAsync(() => eventService.upcoming(6))
  const covers = useMedia((data ?? []).map((e) => e.cover_path))
  return (
    <section>
      <SectionHeader title={t('home.events')} to="/events" className="px-5 lg:px-10" />
      {error ? (
        <div className="px-5 lg:px-10">
          <ErrorState message={error.message} onRetry={reload} />
        </div>
      ) : data && data.length === 0 ? (
        <div className="px-5 lg:px-10">
          <Card className="px-5 py-8 text-center">
            <p className="text-sm text-pearl">No upcoming events yet</p>
            <p className="mt-1 text-xs leading-relaxed text-silver">Events from verified associations will appear here once published.</p>
            <Link to="/associations" className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-gold">
              Explore associations <ChevronRight className="size-3.5" />
            </Link>
          </Card>
        </div>
      ) : (
        <div className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-1 lg:px-10">
          {loading && [0, 1].map((i) => <Skeleton key={i} className="h-72 w-72 shrink-0 rounded-card" />)}
          {data?.map((e) => <EventCard key={e.id} e={e} cover={covers[e.cover_path ?? '']} className="w-72 shrink-0 snap-start" />)}
        </div>
      )}
    </section>
  )
}

function AssociationsSection() {
  const { data } = useAsync(() => associationService.featured(8))
  const logos = useMedia((data ?? []).map((a) => a.logo_path))
  if (!data?.length) return null
  return (
    <section>
      <SectionHeader title="Verified associations" to="/associations" className="px-5 lg:px-10" />
      <div className="no-scrollbar flex snap-x gap-3 overflow-x-auto px-5 lg:px-10">
        {data.map((a) => (
          <Link key={a.id} to={`/associations/${a.id}`} className="w-44 shrink-0 snap-start">
            <Card className="h-full p-4 transition-colors hover:border-gold/40">
              <AssocLogo a={a} url={logos[a.logo_path ?? '']} size={48} />
              <p className="mt-3 flex items-center gap-1 text-sm font-medium">
                <span className="line-clamp-2">{a.name}</span>
              </p>
              <p className="mt-1 text-[0.7rem] text-silver">{[a.district, `${a.follower_count} followers`].filter(Boolean).join(' · ')}</p>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  )
}

function FeedSection() {
  const { t } = useApp()
  return (
    <section className="px-5 lg:px-10">
      <SectionHeader title={t('home.feed')} to="/community" />
      <HomeFeed />
    </section>
  )
}

function BusinessesSection() {
  const { t } = useApp()
  const { data, loading } = useAsync(() => communityServices.list('businesses'))
  return (
    <section>
      <SectionHeader title={t('home.businesses')} to="/businesses" className="px-5 lg:px-10" />
      <div className="no-scrollbar flex snap-x gap-3 overflow-x-auto px-5 lg:px-10">
        {loading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-36 w-52 shrink-0 rounded-card" />)}
        {data?.slice(0,8).map((b) => (
          <Link key={b.id} to={`/businesses/${b.id}`} className="w-52 shrink-0 snap-start">
            <Card className="h-full p-5 transition-colors hover:border-gold/40">
              <div className="grid size-11 place-items-center rounded-xl border border-gunmetal"><Store className="size-4 text-gold"/></div>
              <p className="mt-4 flex items-center gap-1.5 text-[0.92rem] font-medium text-pearl">
                <span className="truncate">{b.title}</span>
                {b.verified && <Verified className="size-3.5" />}
              </p>
              <p className="mt-1 line-clamp-2 text-xs text-silver">{b.summary}</p>
              <p className="mt-3 text-xs text-gold">{b.district||b.category}</p>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  )
}

function HeritageSection() {
  const { t } = useApp()
  const { data, loading } = useAsync(() => communityServices.list('heritage'))
  return (
    <section className="px-5 lg:px-10">
      <SectionHeader title={t('home.heritage')} to="/heritage" />
      <div className="grid gap-4 sm:grid-cols-2">
        {loading && [0, 1].map((i) => <Skeleton key={i} className="aspect-[4/3] rounded-card" />)}
        {data?.slice(0,4).map((h) => (
          <Link key={h.id} to={`/heritage/${h.id}`} className="group">
            <Card className="flex h-full min-h-36 items-center gap-4 p-5 transition-colors hover:border-gold/40"><div className="grid size-12 shrink-0 place-items-center rounded-xl border border-gunmetal"><Landmark className="size-5 text-gold"/></div><div><p className="text-[0.62rem] uppercase tracking-wider text-gold">{h.kind.replace(/_/g,' ')}</p><p className="mt-2 font-medium">{h.title}</p><p className="mt-1 line-clamp-2 text-xs text-silver">{h.summary}</p></div></Card>
          </Link>
        ))}
      </div>
    </section>
  )
}
