export type Locale = 'en' | 'slm' | 'ms' | 'si' | 'ta'

export const LOCALES: { code: Locale; label: string; native: string; ready: boolean }[] = [
  { code: 'en', label: 'English', native: 'English', ready: true },
  { code: 'slm', label: 'Sri Lankan Malay', native: 'Melayu Sri Lanka', ready: false },
  { code: 'ms', label: 'Standard Malay', native: 'Bahasa Melayu', ready: false },
  { code: 'si', label: 'Sinhala', native: 'සිංහල', ready: false },
  { code: 'ta', label: 'Tamil', native: 'தமிழ்', ready: false },
]

const en = {
  'app.name': 'Kita Melayu',
  'app.tagline': 'Uniting all Sri Lankan Malays',
  'nav.home': 'Home',
  'nav.explore': 'Explore',
  'nav.matches': 'Matches',
  'nav.messages': 'Messages',
  'nav.profile': 'Profile',
  'home.greeting': 'Assalamu Alaikum',
  'home.quick': 'Community',
  'home.janazah': 'Janazah announcements',
  'home.events': 'Upcoming events',
  'home.feed': 'Community feed',
  'home.businesses': 'Suggested businesses',
  'home.heritage': 'From the archive',
  'home.forever': 'Find your forever.',
  'common.seeAll': 'See all',
  'common.demo': 'Demo content',
  'common.retry': 'Try again',
  'common.continue': 'Continue',
  'common.save': 'Save changes',
  'common.cancel': 'Cancel',
  'auth.signIn': 'Sign in',
  'auth.signUp': 'Create account',
  'auth.guest': 'Continue as guest',
  'auth.email': 'Email address',
  'auth.password': 'Password',
  'auth.name': 'Full name',
  'auth.forgot': 'Forgot password?',
} as const

export type MessageKey = keyof typeof en
export type Messages = Record<MessageKey, string>

/**
 * Additional locales are partial; any missing key falls back to English.
 * Translators can fill these dictionaries without touching components.
 */
export const MESSAGES: Record<Locale, Partial<Messages>> = {
  en,
  slm: { 'home.greeting': 'Assalamu Alaikum', 'nav.home': 'Rumah' },
  ms: { 'nav.home': 'Utama', 'nav.explore': 'Teroka', 'nav.messages': 'Mesej', 'nav.profile': 'Profil', 'app.tagline': 'Menyatukan semua Melayu Sri Lanka' },
  si: {},
  ta: {},
}

export function translate(locale: Locale, key: MessageKey): string {
  return MESSAGES[locale][key] ?? en[key]
}
