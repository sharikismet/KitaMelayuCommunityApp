/**
 * SYNTHETIC DEMONSTRATION DATA.
 * Every person, business and announcement below is fictional and exists only
 * to illustrate the interface until the Supabase backend is connected.
 */
import type { MatrimonyAnswers } from '@/lib/compatibility'

export const DISTRICTS = ['Colombo', 'Kandy', 'Hambantota', 'Gampaha', 'Kurunegala', 'Badulla', 'Trincomalee'] as const

export type Announcement = { id: string; eyebrow: string; title: string; body: string; cta: string }
export type Janazah = {
  id: string
  name: string
  age: number
  district: string
  dateOfDeath: string
  prayerTime: string
  mosque: string
  burial: string
}
export type CommunityEvent = {
  id: string
  title: string
  category: string
  date: string
  day: string
  month: string
  venue: string
  organizer: string
  attending: number
}
export type Post = {
  id: string
  author: string
  role: string
  time: string
  body: string
  reactions: number
  comments: number
  image?: string
}
export type Business = { id: string; name: string; category: string; district: string; rating: number; verified: boolean }
export type Heritage = { id: string; title: string; kicker: string; minutes: number; image: string }
export type Match = {
  id: string
  initials: string
  firstName: string
  age: number
  district: string
  profession: string
  education: string
  photoHidden: boolean
  familyInvolved: boolean
  verified: boolean
  about: string
  answers: MatrimonyAnswers
}
export type Interest = { id: string; matchId: string; direction: 'received' | 'sent'; status: 'pending' | 'accepted' | 'declined'; when: string }
export type Conversation = { id: string; matchId?: string; name: string; initials: string; preview: string; time: string; unread: number; kind: 'matrimony' | 'community' }
export type Message = { id: string; from: 'me' | 'them'; text: string; time: string }

export const announcements: Announcement[] = [
  {
    id: 'a1',
    eyebrow: 'Community announcement',
    title: 'Malay Heritage Week 2025',
    body: 'A week of songket, music and remembrance across Colombo and Hambantota.',
    cta: 'View programme',
  },
]

export const janazah: Janazah[] = [
  { id: 'j1', name: 'Haji Abdul Raheem Saldin', age: 84, district: 'Colombo', dateOfDeath: '27 Nov', prayerTime: 'After Asr, 3:45 PM', mosque: 'Masjid Al-Abrar, Slave Island', burial: 'Kuppiyawatte Burial Ground' },
  { id: 'j2', name: 'Hajjah Noor Zaneeya Bongso', age: 76, district: 'Hambantota', dateOfDeath: '26 Nov', prayerTime: 'After Zuhr, 1:15 PM', mosque: 'Grand Mosque, Hambantota', burial: 'Hambantota Muslim Cemetery' },
  { id: 'j3', name: 'Mr. Tuan Mohamed Dole', age: 68, district: 'Kandy', dateOfDeath: '25 Nov', prayerTime: 'After Maghrib, 6:20 PM', mosque: 'Meera Makam Mosque', burial: 'Kandy Muslim Burial Ground' },
]

export const events: CommunityEvent[] = [
  { id: 'e1', title: 'Annual Malay Cultural Evening', category: 'Culture', date: 'Sat, 14 Dec · 6:30 PM', day: '14', month: 'DEC', venue: 'BMICH, Colombo', organizer: 'Sri Lanka Malay Confederation', attending: 412 },
  { id: 'e2', title: 'Inter-Association Rugby Sevens', category: 'Sports', date: 'Sun, 22 Dec · 9:00 AM', day: '22', month: 'DEC', venue: 'Havelock Park', organizer: 'Malay Sports Club', attending: 238 },
  { id: 'e3', title: 'Bahasa Melayu Weekend Circle', category: 'Learning', date: 'Sat, 4 Jan · 10:00 AM', day: '04', month: 'JAN', venue: 'Kompannaveediya', organizer: 'Bahasa Initiative', attending: 64 },
]

export const posts: Post[] = [
  { id: 'p1', author: 'Conference of Sri Lanka Malays', role: 'Verified association', time: '2h', body: 'Alhamdulillah — our scholarship fund has now supported 120 students this year. Applications for 2026 open on 1 January.', reactions: 214, comments: 18 },
  { id: 'p2', author: 'Faiza Weerabangsa', role: 'Member · Kandy', time: '5h', body: 'Found my grandmother’s 1952 wedding photograph while sorting the old almirah. The songket is still remarkable. Sharing for the heritage archive.', reactions: 96, comments: 23, image: 'images/songket.jpg' },
  { id: 'p3', author: 'Malay Sports Club', role: 'Verified association', time: '1d', body: 'Squad selections for the Sevens are complete. Thank you to everyone who trialled — training resumes Thursday at 5 PM.', reactions: 58, comments: 7 },
]

export const businesses: Business[] = [
  { id: 'b1', name: 'Saldin Atelier', category: 'Bespoke tailoring', district: 'Colombo 02', rating: 4.9, verified: true },
  { id: 'b2', name: 'Rempah House', category: 'Malay cuisine', district: 'Dehiwala', rating: 4.8, verified: true },
  { id: 'b3', name: 'Jurangpathy Legal', category: 'Legal services', district: 'Colombo 07', rating: 4.7, verified: false },
  { id: 'b4', name: 'Kapitan Travels', category: 'Hajj & Umrah', district: 'Kandy', rating: 4.8, verified: true },
]

export const heritage: Heritage[] = [
  { id: 'h1', title: 'The Malay Regiment of Ceylon, 1817–1873', kicker: 'History', minutes: 8, image: 'images/mosque.jpg' },
  { id: 'h2', title: 'Songket: threads of memory', kicker: 'Craft', minutes: 5, image: 'images/songket.jpg' },
]

export const myAnswers: MatrimonyAnswers = {
  marriageTimeline: '1-2-years',
  religiosity: 4,
  wantsChildren: 'yes',
  familyInvolvement: 'moderate',
  livingPreference: 'nearby',
  relocate: false,
  smoking: false,
  education: 3,
  values: ['Faith', 'Family', 'Honesty', 'Service'],
  interests: ['Travel', 'Cooking', 'Reading', 'Cricket'],
}

export const matches: Match[] = [
  { id: 'm1', initials: 'AS', firstName: 'Aisha', age: 27, district: 'Colombo', profession: 'Architect', education: 'MSc, University of Moratuwa', photoHidden: true, familyInvolved: true, verified: true, about: 'Calm, curious and close to my family. Looking for a partner who values faith and kindness.', answers: { marriageTimeline: '1-2-years', religiosity: 4, wantsChildren: 'yes', familyInvolvement: 'moderate', livingPreference: 'nearby', relocate: false, smoking: false, education: 4, values: ['Faith', 'Family', 'Kindness'], interests: ['Travel', 'Reading', 'Design'] } },
  { id: 'm2', initials: 'NJ', firstName: 'Nadia', age: 29, district: 'Kandy', profession: 'Pharmacist', education: 'BPharm, University of Peradeniya', photoHidden: true, familyInvolved: true, verified: true, about: 'Practising, grounded and fond of long drives through the hill country.', answers: { marriageTimeline: 'within-1-year', religiosity: 5, wantsChildren: 'yes', familyInvolvement: 'high', livingPreference: 'with-family', relocate: false, smoking: false, education: 3, values: ['Faith', 'Service'], interests: ['Cooking', 'Gardening'] } },
  { id: 'm3', initials: 'ZB', firstName: 'Zahra', age: 26, district: 'Gampaha', profession: 'Software engineer', education: 'BSc, SLIIT', photoHidden: false, familyInvolved: false, verified: false, about: 'Ambitious but family first. Weekend baker and cricket fan.', answers: { marriageTimeline: '2-plus-years', religiosity: 3, wantsChildren: 'open', familyInvolvement: 'low', livingPreference: 'independent', relocate: true, smoking: false, education: 3, values: ['Honesty', 'Ambition'], interests: ['Cricket', 'Cooking', 'Tech'] } },
]

export const interests: Interest[] = [
  { id: 'i1', matchId: 'm2', direction: 'received', status: 'pending', when: 'Today' },
  { id: 'i2', matchId: 'm1', direction: 'sent', status: 'accepted', when: 'Yesterday' },
]

export const conversations: Conversation[] = [
  { id: 'c1', matchId: 'm1', name: 'Aisha', initials: 'AS', preview: 'My mother would be happy to speak with yours this weekend.', time: '09:42', unread: 2, kind: 'matrimony' },
  { id: 'c2', name: 'Malay Sports Club', initials: 'MS', preview: 'Your registration for the Sevens is confirmed.', time: 'Tue', unread: 0, kind: 'community' },
  { id: 'c3', name: 'Rempah House', initials: 'RH', preview: 'Thank you — the catering quote is attached.', time: 'Mon', unread: 0, kind: 'community' },
]

export const messages: Record<string, Message[]> = {
  c1: [
    { id: '1', from: 'them', text: 'Assalamu Alaikum. Thank you for accepting.', time: '09:30' },
    { id: '2', from: 'me', text: 'Wa alaikum assalam. The pleasure is mine — your profile was very thoughtful.', time: '09:35' },
    { id: '3', from: 'them', text: 'My mother would be happy to speak with yours this weekend.', time: '09:42' },
  ],
  c2: [{ id: '1', from: 'them', text: 'Your registration for the Sevens is confirmed.', time: 'Tue' }],
  c3: [{ id: '1', from: 'them', text: 'Thank you — the catering quote is attached.', time: 'Mon' }],
}
