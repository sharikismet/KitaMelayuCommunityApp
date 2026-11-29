import type { Role } from '@/services/auth'

/** Platform-wide roles (distinct from roles inside an individual organisation). */
export const PLATFORM_ROLE_LABEL: Record<Role, string> = {
  member: 'Member',
  verified_rep: 'Verified representative',
  moderator: 'Moderator',
  admin: 'Administrator',
}

const ORDER: Role[] = ['admin', 'moderator', 'verified_rep', 'member']

/** e.g. "Administrator" or "Moderator · Verified representative". */
export function platformRoleLabel(roles: Role[] | undefined) {
  const elevated = ORDER.filter((r) => r !== 'member' && roles?.includes(r))
  return elevated.length ? elevated.map((r) => PLATFORM_ROLE_LABEL[r]).join(' · ') : PLATFORM_ROLE_LABEL.member
}

export const isAdmin = (roles?: Role[]) => !!roles?.includes('admin')
export const isStaff = (roles?: Role[]) => !!roles?.some((r) => r === 'moderator' || r === 'admin')
export const canReviewJanazah = (roles?: Role[]) => !!roles?.some((r) => r === 'verified_rep' || r === 'moderator' || r === 'admin')
