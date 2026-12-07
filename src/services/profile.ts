import { optimizeDisplayImage } from '@/lib/imageOptimization'
import { queueAbandonedUpload } from '@/lib/abandonedUpload'
/** Member profile, privacy settings and avatar storage. */
import { friendlyError, supabase } from '@/lib/supabase'
import type { Locale } from '@/i18n/locales'

export type Profile = {
  id: string
  full_name: string
  headline: string | null
  district: string | null
  bio: string | null
  avatar_path: string | null
  is_public: boolean
  connection_discoverable: boolean
  show_district: boolean
  locale: Locale
  created_at: string
}

export type PrivacySettings = {
  read_receipts: boolean
  tree_searchable: boolean
  matrimony_visible: boolean
  hide_photos: boolean
  family_access: boolean
  ancestor_check: boolean
}

export type ProfileStats = { posts: number; events: number; family: number; connections: number }

const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_AVATAR = 5 * 1024 * 1024

export const profileService = {
  async get(userId: string): Promise<Profile> {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single()
    if (error) throw friendlyError(error)
    return data as Profile
  },

  async update(userId: string, patch: Partial<Pick<Profile, 'full_name' | 'headline' | 'district' | 'bio' | 'is_public' | 'connection_discoverable' | 'show_district' | 'locale'>>) {
    const { data, error } = await supabase.from('profiles').update(patch).eq('id', userId).select('*').single()
    if (error) throw friendlyError(error)
    if (patch.full_name) await supabase.auth.updateUser({ data: { full_name: patch.full_name } })
    return data as Profile
  },

  /** Private bucket: avatars are served through short-lived signed URLs. */
  async avatarUrl(path: string | null): Promise<string | null> {
    if (!path) return null
    const { data } = await supabase.storage.from('avatars').createSignedUrl(path, 60 * 60)
    return data?.signedUrl ?? null
  },

  async uploadAvatar(userId: string, file: File, previousPath: string | null): Promise<Profile> {
    if (!AVATAR_TYPES.includes(file.type)) throw new Error('Please choose a JPEG, PNG or WebP image.')
    if (file.size > MAX_AVATAR) throw new Error('Images must be smaller than 5 MB.')
    file = await optimizeDisplayImage(file, 512, 0.84)
    const ext = file.type.split('/')[1].replace('jpeg', 'jpg')
    const path = `${userId}/avatar-${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage.from('avatars').upload(path, file, { contentType: file.type, upsert: false })
    if (error) throw friendlyError(error)
    const { data, error: updErr } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', userId).select('*').single()
    if (updErr) {
      await queueAbandonedUpload('avatars',path)
      throw friendlyError(updErr)
    }
    if (previousPath) await supabase.storage.from('avatars').remove([previousPath])
    return data as Profile
  },

  async removeAvatar(userId: string, path: string): Promise<Profile> {
    const { data, error } = await supabase.from('profiles').update({ avatar_path: null }).eq('id', userId).select('*').single()
    if (error) throw friendlyError(error)
    await supabase.storage.from('avatars').remove([path])
    return data as Profile
  },

  async getSettings(userId: string): Promise<PrivacySettings> {
    const { data, error } = await supabase.from('user_settings').select('*').eq('user_id', userId).maybeSingle()
    if (error) throw friendlyError(error)
    if (data) return data as PrivacySettings
    // Self-heal for accounts created before provisioning existed.
    const { data: created, error: insErr } = await supabase.from('user_settings').insert({ user_id: userId }).select('*').single()
    if (insErr) throw friendlyError(insErr)
    return created as PrivacySettings
  },

  async updateSettings(userId: string, patch: Partial<PrivacySettings>) {
    const { error } = await supabase.from('user_settings').update(patch).eq('user_id', userId)
    if (error) throw friendlyError(error)
  },

  async stats(userId: string): Promise<ProfileStats> {
    const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0
    const [posts, events, family, connections] = await Promise.all([
      supabase.rpc('community_post_count').then(({data})=>typeof data==='number'?data:0),
      count(supabase.from('event_rsvps').select('event_id', { count: 'exact', head: true }).eq('user_id', userId)),
      // Family trees are reached only through Kita Roots functions (owned and shared trees).
      supabase.rpc('genealogy_tree_count').then(({ data }) => (typeof data === 'number' ? data : 0)),
      supabase.rpc('community_connections').then(({data})=>(data??[]).filter((x:{status:string})=>x.status==='accepted').length),
    ])
    return { posts, events, family, connections }
  },
}
