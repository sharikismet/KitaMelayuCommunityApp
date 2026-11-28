/**
 * Centralized data access.
 *
 * Screens call these functions only. While no backend is connected they
 * resolve synthetic demo data with realistic latency. When Supabase is
 * connected each function becomes a typed query, e.g.
 *   supabase.from('janazah_announcements').select('*').eq('status','published')
 * Row Level Security on the server decides what each user may read.
 */
import * as demo from '@/data/demo'
import { computeCompatibility } from '@/lib/compatibility'

export const IS_DEMO = true

const latency = <T,>(data: T, ms = 650) => new Promise<T>((r) => setTimeout(() => r(structuredClone(data)), ms))

export const api = {
  home: {
    announcements: () => latency(demo.announcements, 400),
    janazah: () => latency(demo.janazah.slice(0, 2)),
    events: () => latency(demo.events),
    feed: () => latency(demo.posts, 900),
    businesses: () => latency(demo.businesses),
    heritage: () => latency(demo.heritage),
  },
  matrimony: {
    suggestions: () =>
      latency(
        demo.matches
          .map((m) => ({ ...m, compatibility: computeCompatibility(demo.myAnswers, m.answers) }))
          .sort((a, b) => b.compatibility.score - a.compatibility.score),
        800,
      ),
    interests: () => latency(demo.interests),
  },
  messages: {
    conversations: () => latency(demo.conversations),
    thread: (id: string) => latency(demo.messages[id] ?? [], 400),
  },
}

export type SuggestedMatch = Awaited<ReturnType<typeof api.matrimony.suggestions>>[number]
