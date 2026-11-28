import { useEffect, useState } from 'react'
import { mediaUrls } from '@/lib/media'

/** Signed URLs for a set of community-media paths. */
export function useMedia(paths: (string | null | undefined)[]) {
  const key = paths.filter(Boolean).sort().join('|')
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!key) return
    let alive = true
    mediaUrls(key.split('|')).then((u) => alive && setUrls((prev) => ({ ...prev, ...u })))
    return () => {
      alive = false
    }
  }, [key])
  return urls
}
