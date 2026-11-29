import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { useApp } from '@/app/AppContext'
import { useToast } from '@/components/ui/Toast'

/** Real Supabase sign-out with error feedback; replaces history so Back cannot return to private screens. */
export function useSignOut() {
  const { signOut } = useApp()
  const toast = useToast()
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async () => {
    setBusy(true)
    try {
      await signOut()
      nav('/auth/login', { replace: true })
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }, [signOut, nav, toast])
  return { signOut: run, busy }
}
