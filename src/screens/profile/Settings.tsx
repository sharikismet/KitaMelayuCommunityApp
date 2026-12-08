import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { AlertTriangle, Camera, Check, ChevronRight, Moon, Sun, Trash2 } from 'lucide-react'
import { initialsOf, useApp } from '@/app/AppContext'
import { LOCALES } from '@/i18n/locales'
import { authService } from '@/services/auth'
import { rootsService } from '@/services/roots'
import { profileService, type PrivacySettings as Privacy, type Profile } from '@/services/profile'
import { DISTRICTS } from '@/data/districts'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Avatar, Card, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { nativePlugins, takeNativePhoto } from '@/lib/nativeDevice'
import { cn } from '@/lib/asset'

export function EditProfile() {
  const { session, profile, avatarUrl, setProfile } = useApp()
  const toast = useToast()
  const nav = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [form, setForm] = useState({ name: '', headline: '', district: '', bio: '' })
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<{ name?: string; form?: string }>({})
  const userId = session?.user?.id

  useEffect(() => {
    if (profile) setForm({ name: profile.full_name, headline: profile.headline ?? '', district: profile.district ?? '', bio: profile.bio ?? '' })
  }, [profile])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!userId) return
    const name = form.name.trim()
    if (name.length < 2 || name.length > 120) return setError({ name: 'Please enter your name (2–120 characters).' })
    setError({})
    setSaving(true)
    try {
      const updated = await profileService.update(userId, {
        full_name: name,
        headline: form.headline.trim() || null,
        district: form.district || null,
        bio: form.bio.trim().slice(0, 1000) || null,
      })
      setProfile(updated)
      toast('Profile updated')
      nav('/profile')
    } catch (err) {
      setError({ form: (err as Error).message })
    } finally {
      setSaving(false)
    }
  }

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) await upload(file)
  }
  const upload = async (file: File) => {
    if (!userId || uploading) return
    setUploading(true)
    setError({})
    try {
      setProfile(await profileService.uploadAvatar(userId, file, profile?.avatar_path ?? null))
      toast('Photo updated')
    } catch (err) {
      setError({ form: (err as Error).message })
    } finally {
      setUploading(false)
    }
  }

  const removePhoto = async () => {
    if (!userId || !profile?.avatar_path) return
    setUploading(true)
    try {
      setProfile(await profileService.removeAvatar(userId, profile.avatar_path))
      toast('Photo removed')
    } catch (err) {
      setError({ form: (err as Error).message })
    } finally {
      setUploading(false)
    }
  }

  if (!profile) {
    return (
      <>
        <PageHeader title="Edit community profile" />
        <Page className="py-8">
          <ProfileUnavailable />
        </Page>
      </>
    )
  }

  return (
    <>
      <PageHeader title="Edit community profile" />
      <Page className="py-8">
        <form onSubmit={submit} className="flex flex-col gap-6 pb-10" noValidate>
          {error.form && (
            <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">
              {error.form}
            </p>
          )}
          <div className="flex items-center gap-5">
            <div className="relative">
              <Avatar initials={initialsOf(form.name) || 'K'} src={avatarUrl} size={76} gold />
              {uploading && <span className="absolute inset-0 animate-pulse rounded-full bg-obsidian/60" />}
            </div>
            <div className="flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onFile} />
              <Button type="button" variant="outline" size="sm" loading={uploading} icon={<Camera className="size-3.5" />} onClick={() => fileRef.current?.click()}>
                Choose from gallery
              </Button>
              {nativePlugins()?.Camera && <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={async()=>{try{const f=await takeNativePhoto();if(f)await upload(f)}catch{toast('Camera unavailable or cancelled. You can choose a photo instead.')}}}>Take photo</Button>}
              {profile.avatar_path && (
                <Button type="button" variant="ghost" size="sm" disabled={uploading} icon={<Trash2 className="size-3.5" />} onClick={removePhoto}>
                  Remove
                </Button>
              )}
            </div>
          </div>
          <p className="-mt-3 text-xs text-silver">Photos are stored privately and shown only to signed-in members. JPEG, PNG or WebP, up to 5 MB.</p>
          <Field label="Full name" value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} error={error.name} />
          <Field label="Headline" value={form.headline} maxLength={120} placeholder="e.g. Architect · Volunteer" onChange={(e) => setForm({ ...form, headline: e.target.value })} />
          <div>
            <label className="mb-2 block text-[0.72rem] font-medium uppercase tracking-[0.16em] text-silver" htmlFor="district">
              District
            </label>
            <select id="district" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} className="h-[3.25rem] w-full rounded-2xl border border-gunmetal bg-graphite px-4 text-[0.95rem] text-pearl outline-none focus:border-gold/60">
              <option value="">Not specified</option>
              {DISTRICTS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </div>
          <TextArea label="About" value={form.bio} onChange={(bio) => setForm({ ...form, bio })} placeholder="A few words about yourself and your family roots." />
          <p className="text-xs leading-relaxed text-silver">This is your community profile, visible to signed-in members only. Your matrimonial profile is managed separately and is never shown here.</p>
          <Button type="submit" size="lg" block loading={saving}>
            Save changes
          </Button>
        </form>
      </Page>
    </>
  )
}

function ProfileUnavailable() {
  const { refreshSession } = useApp()
  return <ErrorState message="We could not load your profile. If this persists, the community database may not be set up yet." onRetry={() => void refreshSession()} />
}

function SettingRow({ title, body, children }: { title: string; body?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 px-5 py-4">
      <div className="flex-1">
        <p className="text-[0.9rem] text-pearl">{title}</p>
        {body && <p className="mt-0.5 text-xs leading-relaxed text-silver">{body}</p>}
      </div>
      {children}
    </div>
  )
}

type PrivacyState = Privacy & Pick<Profile, 'is_public' | 'connection_discoverable' | 'show_district'>
type PrivacyKey = keyof PrivacyState

const PRIVACY_GROUPS: { title: string; rows: [PrivacyKey, string, string][] }[] = [
  {
    title: 'Community profile',
    rows: [
      ['is_public', 'Visible to members', 'Signed-in members can find your community profile. Guests never can.'],
      ['connection_discoverable', 'Allow connection discovery', 'Let signed-in members find you and send a connection request.'],
      ['show_district', 'Show district', 'Display your district on posts and your profile.'],
    ],
  },
  { title: 'Family Roots', rows: [['tree_searchable', 'Let other families discover my ancestors', 'Only deceased ancestors you mark as discoverable. Living relatives and children are never shown.']] },
  { title: 'Messaging', rows: [['read_receipts', 'Read receipts', 'In Matrimony conversations, shown only when both members enable them.']] },
]

export function PrivacySettings() {
  const { session, profile, setProfile } = useApp()
  const toast = useToast()
  const userId = session?.user?.id
  const [s, setS] = useState<PrivacyState | null>(null)
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!userId || !profile) return
    setError(undefined)
    profileService
      .getSettings(userId)
      .then((settings) => setS({ ...settings, is_public: profile.is_public, connection_discoverable: profile.connection_discoverable, show_district: profile.show_district }))
      .catch((e: Error) => setError(e.message))
    // Only reload when the user changes or on retry, not on every profile edit.
  }, [userId, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: PrivacyKey) => async (v: boolean) => {
    if (!s || !userId) return
    const prev = s
    setS({ ...s, [k]: v })
    try {
      if (k === 'is_public' || k === 'connection_discoverable' || k === 'show_district') setProfile(await profileService.update(userId, { [k]: v }))
      // Discovery goes through Family Roots so suggestions are added or withdrawn immediately.
      else if (k === 'tree_searchable') await rootsService.setDiscovery(v)
      else await profileService.updateSettings(userId, { [k]: v })
      toast('Preference saved')
    } catch (e) {
      setS(prev)
      toast((e as Error).message)
    }
  }

  return (
    <>
      <PageHeader title="Privacy & visibility" />
      <Page className="flex flex-col gap-8 py-8 pb-12">
        {(error || (!profile && session)) && <ErrorState message={error} onRetry={() => setAttempt((a) => a + 1)} />}
        {!s && !error && profile && [0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-card" />)}
        {s &&
          PRIVACY_GROUPS.map((g) => (
            <section key={g.title}>
              <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">{g.title}</h2>
              <Card className="divide-y divide-gunmetal">
                {g.rows.map(([k, title, body]) => (
                  <SettingRow key={k} title={title} body={body}>
                    <Toggle label={title} checked={s[k]} onChange={set(k)} />
                  </SettingRow>
                ))}
              </Card>
            </section>
          ))}
        {s && (
          <section>
            <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Matrimony</h2>
            <Link to="/matches/settings" className="block">
              <Card className="flex items-center gap-4 px-5 py-4 transition-colors hover:border-gold/30">
                <div className="flex-1">
                  <p className="text-[0.9rem] text-pearl">Matrimonial privacy</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-silver">
                    {s.matrimony_visible ? 'Visible to mutually eligible members.' : 'Hidden from introductions.'} Photographs are always private and shared only within an accepted introduction.
                    {s.family_access ? ' A family representative supports your search.' : ''} Managed separately in Matrimony.
                  </p>
                </div>
                <ChevronRight className="size-4 text-silver" />
              </Card>
            </Link>
          </section>
        )}
      </Page>
    </>
  )
}

export function Preferences() {
  const { theme, setTheme, locale, setLocale } = useApp()
  return (
    <>
      <PageHeader title="Appearance & language" />
      <Page className="flex flex-col gap-8 py-8 pb-12">
        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Appearance</h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { id: 'dark' as const, label: 'Obsidian', icon: Moon, swatch: 'bg-[#080808]' },
              { id: 'light' as const, label: 'Ivory', icon: Sun, swatch: 'bg-[#FAF7F0]' },
            ].map(({ id, label, icon: Icon, swatch }) => (
              <button
                key={id}
                onClick={() => setTheme(id)}
                aria-pressed={theme === id}
                className={cn('rounded-card border p-3 text-left transition-all', theme === id ? 'border-gold/70 shadow-gold' : 'border-gunmetal')}
              >
                <div className={cn('flex h-24 items-end rounded-2xl border border-[#C9AA73]/30 p-3', swatch)}>
                  <span className="h-1.5 w-10 rounded-full bg-[#C9AA73]" />
                </div>
                <div className="mt-3 flex items-center justify-between px-1">
                  <span className="flex items-center gap-2 text-sm">
                    <Icon className="size-4 text-gold" /> {label}
                  </span>
                  {theme === id && <Check className="size-4 text-gold" />}
                </div>
              </button>
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Language</h2>
          <Card className="divide-y divide-gunmetal">
            {LOCALES.map((l) => (
              <button key={l.code} onClick={() => setLocale(l.code)} className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-pearl/[0.02]">
                <div className="flex-1">
                  <p className="text-[0.9rem]">{l.native}</p>
                  <p className="text-xs text-silver">
                    {l.label}
                    {!l.ready && ' · Translation in progress'}
                  </p>
                </div>
                {locale === l.code && <Check className="size-4 text-gold" />}
              </button>
            ))}
          </Card>
          <p className="mt-3 px-1 text-xs leading-relaxed text-silver">Only English is complete. Other languages are in progress and show English wherever a translation is missing. Your choice is saved on this device and to your profile.</p>
        </section>
      </Page>
    </>
  )
}

export function DeleteAccount() {
  const { session, signOut, refreshSession } = useApp()
  const nav = useNavigate()
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [preflight,setPreflight]=useState<{userId:string;blocker:string|null}|null>(null)
  const [attempt,setAttempt]=useState(0)
  const [storage,setStorage]=useState<{userId:string;owned:number;queued:number;eligible:number;review:number;active_avatar:boolean}|null>(null)
  const [queueBusy,setQueueBusy]=useState(false),[queueConfirm,setQueueConfirm]=useState(false),[queueNotice,setQueueNotice]=useState('')
  const [avatarConfirm,setAvatarConfirm]=useState(false)
  const userId=session?.user?.id
  const identity=useRef(userId);identity.current=userId
  useEffect(()=>{
    let active=true;setPreflight(null);setStorage(null);setQueueConfirm(false);setAvatarConfirm(false);setError(undefined);setConfirm('')
    if(userId)void authService.accountDeletionBlocker().then(blocker=>{if(active)setPreflight({userId,blocker})}).catch(()=>{if(active)setError('Could not check deletion readiness. Retry before continuing.')})
    if(userId)void authService.accountStorageReadiness().then(data=>{if(active)setStorage({userId,...data})}).catch(()=>{if(active)setStorage(null)})
    return()=>{active=false}
  },[userId,attempt])
  useEffect(()=>{setQueueNotice('');setQueueBusy(false)},[userId])
  const queue=async()=>{
    if(!userId||storage?.userId!==userId||!storage.eligible||!queueConfirm||queueBusy||loading)return
    setQueueBusy(true);setQueueNotice('');setError(undefined)
    try{const n=await authService.queueDetachedAccountUploads(userId);if(identity.current!==userId)return;setQueueNotice(`${n} detached file(s) queued. Removal is not immediate; server cleanup must be enabled and verified first.`);setAttempt(a=>a+1)}catch(e){if(identity.current===userId)setError((e as Error).message)}finally{if(identity.current===userId)setQueueBusy(false)}
  }
  const detachAvatar=async()=>{
    if(!userId||storage?.userId!==userId||!storage.active_avatar||!avatarConfirm||queueBusy||loading)return
    setQueueBusy(true);setQueueNotice('');setError(undefined)
    try{const removed=await authService.detachAccountAvatar(userId);if(identity.current!==userId)return;setQueueNotice(removed?'Profile photo removed from your profile and queued for cleanup. Stored bytes have not yet been removed.':'No current photo to remove.');setAttempt(a=>a+1);await refreshSession().catch(()=>{})}catch(e){if(identity.current===userId)setError((e as Error).message)}finally{if(identity.current===userId)setQueueBusy(false)}
  }
  const ready=!!userId&&preflight?.userId===userId&&preflight.blocker===null
  const remove = async () => {
    if (!session?.user || !ready || loading || queueBusy || confirm!=='DELETE') return
    setLoading(true)
    setError(undefined)
    try {
      const deletingId=session.user.id
      await authService.deleteAccount(deletingId)
      if(identity.current!==deletingId&&identity.current!==undefined)return
      // The account no longer exists; clear any remaining local state regardless.
      await signOut().catch(() => {})
      nav('/auth/login', { replace: true })
    } catch (e) {
      if(identity.current===userId){setError((e as Error).message);setLoading(false)}
    }
  }
  return (
    <>
      <PageHeader title="Delete account" />
      <Page className="py-8">
        <Card className="border-red-400/30 p-6">
          <AlertTriangle className="size-6 text-red-300 light:text-red-700" strokeWidth={1.5} />
          <h2 className="mt-4 text-lg font-semibold">This cannot be undone</h2>
          <ul className="mt-4 flex flex-col gap-2 text-sm leading-relaxed text-silver">
            <li>· Your sign-in and community and matrimonial profiles will be removed. Files owned by your account must be safely removed or transferred first; retained shared or public records may require separate review.</li>
            <li>· Family Roots trees you own are deleted (with their archive files). If a tree is shared with collaborators, transfer its ownership or delete it first. Records you added to other members’ trees stay with those trees, without your name.</li>
            <li>· Community posts, comments, connections and messages are removed. Transfer or delete groups that still have other members first.</li>
            <li>· Approved public notices you submitted (such as Janazah announcements) remain, without your name attached.</li>
          </ul>
          <p className="mt-6 text-sm text-silver">
            Prefer a break? You can turn off <span className="text-gold">Appear in introductions</span> in Privacy instead.
          </p>
        </Card>
        <div className="mt-8 flex flex-col gap-5">
          {error && (
            <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">
              {error}
            </p>
          )}
          {preflight&&preflight.userId===userId&&preflight.blocker&&<p role="status" className="rounded-2xl border border-gold/30 p-4 text-sm text-silver">{preflight.blocker}</p>}
          {storage?.userId===userId&&storage&&storage.owned>0&&<Card className="space-y-3 p-4"><h3 className="font-medium">Your stored files</h3><div className="grid grid-cols-2 gap-3 text-sm"><span>Owned files: {storage.owned}</span><span>Already queued: {storage.queued}</span><span>Detached uploads: {storage.eligible}</span><span>Need review: {storage.review}</span></div><p className="text-xs text-silver">Only detached avatar and Janazah uploads can be queued here. Shared, referenced or unsupported files require separate review. No files are removed by this screen.</p>{storage.active_avatar&&<div className="space-y-2 border-t border-gunmetal pt-3"><p className="text-sm font-medium">Prepare your profile photo for cleanup</p><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={avatarConfirm} onChange={e=>setAvatarConfirm(e.target.checked)} disabled={queueBusy}/><span>Remove my current profile photo from my profile and queue its stored file for permanent cleanup.</span></label><Button size="sm" variant="outline" loading={queueBusy} disabled={!avatarConfirm||loading} onClick={()=>void detachAvatar()}>Remove and queue profile photo</Button></div>}{storage.eligible>0&&<><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={queueConfirm} onChange={e=>setQueueConfirm(e.target.checked)} disabled={queueBusy}/><span>Queue my detached uploads for future permanent cleanup (up to 25 per request).</span></label><Button size="sm" variant="outline" loading={queueBusy} disabled={!queueConfirm||loading} onClick={()=>void queue()}>Queue detached uploads</Button></>}{queueNotice&&<p role="status" className="text-xs text-silver">{queueNotice}</p>}</Card>}
          {(!preflight||preflight.userId!==userId)&&!error&&<p role="status" className="text-sm text-silver">Checking account deletion readiness…</p>}{ready&&<p role="status" className="text-sm text-gold">No account-deletion blockers detected. Deletion is permanent.</p>}
          {(!ready||error)&&<Button variant="outline" size="sm" disabled={loading||queueBusy} onClick={()=>setAttempt(a=>a+1)}>Check readiness again</Button>}
          <Field disabled={!ready||loading} label='Type "DELETE" to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} autoCapitalize="characters" />
          <Button variant="danger" size="lg" block disabled={!ready||confirm !== 'DELETE'||loading} loading={loading} onClick={remove}>
            Permanently delete my account
          </Button>
        </div>
      </Page>
    </>
  )
}
