import { useCallback, useEffect, useRef, useState } from 'react'

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(true)
  const generation = useRef(0)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps)

  const load = useCallback(() => {
    const request = ++generation.current
    const current = () => request === generation.current
    setLoading(true)
    setError(null)
    Promise.resolve()
      .then(run)
      .then((d) => { if (current()) setData(d) })
      .catch((e) => { if (current()) setError(e instanceof Error ? e : new Error(String(e))) })
      .finally(() => { if (current()) setLoading(false) })
    return () => {
      if (current()) ++generation.current
    }
  }, [run])

  useEffect(() => {
    load()
    // Invalidate every outstanding request, including manual reloads,
    // when dependencies change or the consuming screen unmounts.
    return () => { ++generation.current }
  }, [load])

  return { data, error, loading, reload: load, setData }
}
