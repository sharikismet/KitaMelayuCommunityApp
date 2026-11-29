import { useApp } from '@/app/AppContext'
import { associationService, canManage, canOrganize, type Association, type Membership } from '@/services/associations'
import { useAsync } from './useAsync'

export type OrgEntry = { association: Association; membership: Membership }

/**
 * The signed-in member's organisations, grouped by what they can do.
 * UI guidance only — every permission is still enforced by the database.
 */
export function useMyOrganisations() {
  const { session } = useApp()
  const uid = session?.kind === 'user' ? session.user.id : null
  const q = useAsync(() => (uid ? associationService.mine(uid) : Promise.resolve([] as OrgEntry[])), [uid])
  const all = q.data ?? []
  const active = all.filter((m) => m.membership.status === 'active')
  return {
    ...q,
    signedIn: !!uid,
    all,
    /** Approved organisations where the member may create events. */
    organiserOf: active.filter((m) => m.association.status === 'approved' && canOrganize(m.membership.role)),
    /** Organisations awaiting or refused verification that the member belongs to. */
    unverified: active.filter((m) => m.association.status !== 'approved'),
    /** Approved organisations where the member lacks organiser permission. */
    withoutPermission: active.filter((m) => m.association.status === 'approved' && !canOrganize(m.membership.role)),
    /** Pending join requests. */
    requested: all.filter((m) => m.membership.status === 'pending'),
    /** Dashboards the member can open (organiser roles, any verification state). */
    dashboards: active.filter((m) => canOrganize(m.membership.role)),
    managerOf: active.filter((m) => canManage(m.membership.role)),
  }
}
