import {
  Bot,
  Briefcase,
  BookOpen,
  CalendarDays,
  ChefHat,
  GitFork,
  HandHeart,
  Landmark,
  Languages,
  MoonStar,
  Store,
  Trophy,
  Users,
  Building2,
  Heart,
  type LucideIcon,
} from 'lucide-react'

export type ModuleDef = { slug: string; title: string; short: string; description: string; icon: LucideIcon; group: 'Community' | 'Heritage' | 'Life' | 'Services'; path?: string }

export const MODULES: ModuleDef[] = [
  { slug: 'janazah', title: 'Janazah announcements', short: 'Janazah', description: 'Verified funeral notices by district, with prayer times and condolences.', icon: MoonStar, group: 'Community', path: '/janazah' },
  { slug: 'events', title: 'Events', short: 'Events', description: 'Cultural evenings, tournaments and gatherings with RSVP and tickets.', icon: CalendarDays, group: 'Community', path: '/events' },
  { slug: 'groups', title: 'Community groups', short: 'Groups', description: 'Member-led groups for families, alumni, sports, districts and shared interests.', icon: Users, group: 'Community', path: '/groups' },
  { slug: 'associations', title: 'Organisations & Associations', short: 'Organisations', description: 'Register, join or manage organisations and host community events.', icon: Building2, group: 'Community', path: '/associations' },
  { slug: 'family-tree', title: 'Kita Roots · Ancestry & family trees', short: 'Kita Roots', description: 'Private family trees, consent-based family connections and heritage archives.', icon: GitFork, group: 'Heritage', path: '/roots' },
  { slug: 'heritage', title: 'Cultural heritage archive', short: 'Heritage', description: 'Photographs, documents and oral histories of our community.', icon: Landmark, group: 'Heritage', path: '/heritage' },
  { slug: 'language', title: 'Sri Lankan Malay language', short: 'Language', description: 'Daily lessons, phrases and pronunciation from native speakers.', icon: Languages, group: 'Heritage', path: '/language' },
  { slug: 'recipes', title: 'Traditional recipes', short: 'Recipes', description: 'Watalappan, nasi goreng, dodol and family recipes.', icon: ChefHat, group: 'Heritage', path: '/recipes' },
  { slug: 'matrimony', title: 'Matrimony', short: 'Matrimony', description: 'Marriage-oriented introductions with family involvement.', icon: Heart, group: 'Life' },
  { slug: 'jobs', title: 'Jobs & careers', short: 'Jobs', description: 'Opportunities posted by community employers and mentors.', icon: Briefcase, group: 'Life', path: '/jobs' },
  { slug: 'sports', title: 'Sports & tournaments', short: 'Sports', description: 'Rugby, cricket and hockey fixtures, teams and results.', icon: Trophy, group: 'Life', path: '/sports' },
  { slug: 'businesses', title: 'Business directory', short: 'Businesses', description: 'Malay-owned businesses, verified by the community.', icon: Store, group: 'Services', path: '/businesses' },
  { slug: 'mosques', title: 'Mosque directory', short: 'Mosques', description: 'Mosques, sourced prayer information and directions across the island.', icon: BookOpen, group: 'Services', path: '/mosques' },
  { slug: 'assistance', title: 'Assistance & fundraising', short: 'Assistance', description: 'Verified appeals and community welfare programmes.', icon: HandHeart, group: 'Services', path: '/assistance' },
  { slug: 'sahabat', title: 'Sahabat knowledge search', short: 'Sahabat', description: 'Deterministic search across approved community information.', icon: Bot, group: 'Services', path: '/sahabat' },
]

export const QUICK_ACCESS = ['janazah', 'events', 'businesses', 'family-tree', 'mosques', 'jobs', 'heritage', 'sahabat'].map(
  (s) => MODULES.find((m) => m.slug === s)!,
)

/** Route for a module: its own screens when built, otherwise the module preview. */
export const moduleHref = (m: ModuleDef) => m.path ?? (m.slug === 'matrimony' ? '/matches' : `/module/${m.slug}`)

/** Modules whose screens are not built yet (shown as upcoming, never as working features). */
export const isUpcoming = (m: ModuleDef) => !m.path && m.slug !== 'matrimony'
