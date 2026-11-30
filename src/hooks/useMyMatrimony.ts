import { useApp } from '@/app/AppContext'
import { matrimonyService } from '@/services/matrimony'
import { useAsync } from './useAsync'

/** The signed-in member's own matrimonial profile (null when they have not opted in). */
export function useMyMatrimony() {
  const { session } = useApp()
  const uid = session?.kind === 'user' ? session.user.id : null
  const q = useAsync(() => (uid ? matrimonyService.mine(uid) : Promise.resolve(null)), [uid])
  return { ...q, profile: q.data, uid }
}
