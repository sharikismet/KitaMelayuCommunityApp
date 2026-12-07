import { optimizeDisplayImage } from '@/lib/imageOptimization'
import { friendlyError, supabase } from '@/lib/supabase'

/**
 * Community media lives in the private `community-media` bucket under
 * associations/<id>/… and events/<id>/…; storage policies decide who may read
 * or write each folder. Images are shown through short-lived signed URLs.
 */
const BUCKET = 'community-media'
const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const cache = new Map<string, { url: string; exp: number }>()

/** Forget signed URLs (called on sign-out so private images are not reused). */
let cacheGeneration = 0
export const clearMediaCache = () => { ++cacheGeneration; cache.clear() }

export async function uploadMedia(folder: `associations/${string}` | `events/${string}`, file: File) {
  if (!TYPES.includes(file.type)) throw new Error('Please choose a JPEG, PNG or WebP image.')
  if (file.size > 10 * 1024 * 1024) throw new Error('Images must be smaller than 10 MB.')
  file = await optimizeDisplayImage(file, 1600)
  const path = `${folder}/${crypto.randomUUID()}.${file.type.split('/')[1].replace('jpeg', 'jpg')}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type })
  if (error) throw friendlyError(error)
  return path
}

export async function removeMedia(paths: (string | null | undefined)[]) {
  const list = paths.filter(Boolean) as string[]
  if (list.length) await supabase.storage.from(BUCKET).remove(list)
}

/** Resolve many paths at once; unreadable paths resolve to null. */
export async function mediaUrls(paths: (string | null | undefined)[]): Promise<Record<string, string>> {
  const ticket = cacheGeneration
  const now = Date.now()
  const out: Record<string, string> = {}
  const missing: string[] = []
  for (const p of new Set(paths.filter(Boolean) as string[])) {
    const hit = cache.get(p)
    if (hit && hit.exp > now) out[p] = hit.url
    else missing.push(p)
  }
  if (missing.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(missing, 3600)
    if (ticket !== cacheGeneration) return {}
    for (const d of data ?? []) {
      if (d.signedUrl && d.path) {
        out[d.path] = d.signedUrl
        cache.set(d.path, { url: d.signedUrl, exp: now + 50 * 60 * 1000 })
      }
    }
  }
  return out
}
