import { Compass, Home, MessageCircle, Sparkles, UserRound, type LucideIcon } from 'lucide-react'
import type { MessageKey } from '@/i18n/locales'

export const NAV: { to: string; key: MessageKey; icon: LucideIcon }[] = [
  { to: '/', key: 'nav.home', icon: Home },
  { to: '/explore', key: 'nav.explore', icon: Compass },
  { to: '/matches', key: 'nav.matches', icon: Sparkles },
  { to: '/messages', key: 'nav.messages', icon: MessageCircle },
  { to: '/profile', key: 'nav.profile', icon: UserRound },
]
