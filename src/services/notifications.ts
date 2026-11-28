import { friendlyError, supabase } from '@/lib/supabase'

export type AppNotification = {
  id: string
  kind: string
  title: string
  body: string | null
  link: string | null
  announcement_id: string | null
  read_at: string | null
  created_at: string
}

export const notificationService = {
  async list(limit = 50) {
    const { data, error } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(limit)
    if (error) throw friendlyError(error)
    return (data ?? []) as AppNotification[]
  },
  async unreadCount() {
    const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
    if (error) return 0
    return count ?? 0
  },
  async markRead(ids?: string[]) {
    const { error } = await supabase.rpc('mark_notifications_read', { _ids: ids ?? null })
    if (error) throw friendlyError(error)
  },
  async remove(id: string) {
    const { error } = await supabase.from('notifications').delete().eq('id', id)
    if (error) throw friendlyError(error)
  },
}
