import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useAsync } from '@/hooks/useAsync'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

describe('useAsync request ordering', () => {
  it('does not let an older reload overwrite the newest response', async () => {
    const first = deferred<string>(), second = deferred<string>()
    const fetcher = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useAsync<string>(fetcher))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
    act(() => { result.current.reload() })
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
    await act(async () => { second.resolve('new') })
    expect(result.current.data).toBe('new')
    await act(async () => { first.resolve('old') })
    expect(result.current.data).toBe('new')
    expect(result.current.loading).toBe(false)
  })

  it('ignores stale failures without clearing the current loading state', async () => {
    const first = deferred<string>(), second = deferred<string>()
    const fetcher = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useAsync<string>(fetcher))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
    act(() => { result.current.reload() })
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
    await act(async () => { first.reject(new Error('old error')) })
    expect(result.current.loading).toBe(true)
    expect(result.current.error).toBeNull()
    await act(async () => { second.resolve('new') })
    expect(result.current.data).toBe('new')
    expect(result.current.loading).toBe(false)
  })

  it('ignores a manual reload from the previous dependency', async () => {
    const old = deferred<string>(), reload = deferred<string>(), next = deferred<string>()
    const fetcher = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(reload.promise).mockReturnValueOnce(next.promise)
    const { result, rerender } = renderHook(({ id }) => useAsync<string>(() => fetcher(id), [id]), { initialProps: { id: 'a' } })
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
    act(() => { result.current.reload() })
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
    rerender({ id: 'b' })
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3))
    await act(async () => { next.resolve('b') })
    await act(async () => { reload.resolve('a'); old.resolve('older a') })
    expect(result.current.data).toBe('b')
  })
})
