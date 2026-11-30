/**
 * SYNTHETIC DEMONSTRATION DATA.
 * Every person, business and announcement below is fictional and exists only
 * to illustrate the interface until the Supabase backend is connected.
 */
export const DISTRICTS = ['Colombo', 'Kandy', 'Hambantota', 'Gampaha', 'Kurunegala', 'Badulla', 'Trincomalee'] as const

export type Announcement = { id: string; eyebrow: string; title: string; body: string; cta: string }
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

export const announcements: Announcement[] = [
  {
    id: 'a1',
    eyebrow: 'Community announcement',
    title: 'Malay Heritage Week 2025',
    body: 'A week of songket, music and remembrance across Colombo and Hambantota.',
    cta: 'View programme',
  },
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
