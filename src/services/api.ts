/**
 * Centralized data access.
 *
 * Remaining demonstration content (community feed, businesses, heritage) for modules
 * not yet built. Kita Matrimony and messaging use real Supabase data
 * (src/services/matrimony.ts) and never use this file. When Supabase is
 * connected each function becomes a typed query, e.g.
 *   supabase.from('events').select('*').eq('status','approved')
 * Row Level Security on the server decides what each user may read.
 */
import * as demo from '@/data/demo'

export const IS_DEMO = true

const latency = <T,>(data: T, ms = 650) => new Promise<T>((r) => setTimeout(() => r(structuredClone(data)), ms))

export const api = {
  home: {
    announcements: () => latency(demo.announcements, 400),
    feed: () => latency(demo.posts, 900),
    businesses: () => latency(demo.businesses),
    heritage: () => latency(demo.heritage),
  },
}

