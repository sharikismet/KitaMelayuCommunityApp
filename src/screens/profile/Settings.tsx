import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { AlertTriangle, Check, Moon, Sun } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { LOCALES } from '@/i18n/locales'
import { authService } from '@/services/auth'
import { DISTRICTS } from '@/data/demo'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Avatar, Card, Toggle } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'

export function EditProfile() {
  const { session } = useApp()
  const toast = useToast()
  const nav = useNavigate()
  const [form, setForm] = useState({ name: session?.user?.name ?? '', headline: 'Architect · Volunteer', district: 'Colombo', bio: 'Proud of our Malay heritage. Interested in family history and community service.' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (form.name.trim().length < 2) return setError('Please enter your name.')
    setError(undefined)
    setSaving(true)
    await new Promise((r) => setTimeout(r, 700))
    setSaving(false)
    toast('Profile updated')
    nav('/profile')
  }

  return (
    <>
      <PageHeader title="Edit community profile" />
      <Page className="py-8">
        <form onSubmit={submit} className="flex flex-col gap-6 pb-10">
          <div className="flex items-center gap-5">
            <Avatar initials={form.name.split(' ').map((p) => p[0]).slice(0, 2).join('') || 'K'} size={76} gold />
            <Button type="button" variant="outline" size="sm">
              Change photo
            </Button>
          </div>
          <Field label="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={error} />
          <Field label="Headline" value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} />
          <div>
            <label className="mb-2 block text-[0.72rem] font-medium uppercase tracking-[0.16em] text-silver" htmlFor="district">
              District
            </label>
            <select id="district" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} className="h-[3.25rem] w-full rounded-2xl border border-gunmetal bg-graphite px-4 text-[0.95rem] text-pearl outline-none focus:border-gold/60">
              {DISTRICTS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </div>
          <TextArea label="About" value={form.bio} onChange={(bio) => setForm({ ...form, bio })} />
          <p className="text-xs leading-relaxed text-silver">This is your public community profile. Your matrimonial profile is managed separately and is never shown here.</p>
          <Button type="submit" size="lg" block loading={saving}>
            Save changes
          </Button>
        </form>
      </Page>
    </>
  )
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

export function PrivacySettings() {
  const toast = useToast()
  const [s, setS] = useState({ publicProfile: true, showDistrict: true, matrimonyVisible: false, hidePhotos: true, familyAccess: true, treeSearchable: false, ancestorCheck: false, readReceipts: true })
  const set = (k: keyof typeof s) => (v: boolean) => {
    setS({ ...s, [k]: v })
    toast('Preference saved')
  }
  return (
    <>
      <PageHeader title="Privacy & visibility" />
      <Page className="flex flex-col gap-8 py-8 pb-12">
        {[
          {
            title: 'Community profile',
            rows: [
              ['publicProfile', 'Visible to members', 'Members can find your community profile.'],
              ['showDistrict', 'Show district', 'Display your district on posts and your profile.'],
            ],
          },
          {
            title: 'Matrimony',
            rows: [
              ['matrimonyVisible', 'Appear in introductions', 'Off by default. Only verified adult members can see you.'],
              ['hidePhotos', 'Hide photographs', 'Photos are revealed only after mutual acceptance.'],
              ['familyAccess', 'Family involvement', 'Allow a nominated guardian to view your introductions.'],
              ['ancestorCheck', 'Shared ancestor check', 'Optionally compare confirmed genealogy records with mutual matches.'],
            ],
          },
          {
            title: 'Family tree',
            rows: [['treeSearchable', 'Searchable by surname', 'Living relatives and children are always hidden.']],
          },
          { title: 'Messaging', rows: [['readReceipts', 'Read receipts', 'Let others see when you have read their message.']] },
        ].map((g) => (
          <section key={g.title}>
            <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">{g.title}</h2>
            <Card className="divide-y divide-gunmetal">
              {g.rows.map(([k, title, body]) => (
                <SettingRow key={k} title={title} body={body}>
                  <Toggle label={title} checked={s[k as keyof typeof s]} onChange={set(k as keyof typeof s)} />
                </SettingRow>
              ))}
            </Card>
          </section>
        ))}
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
        </section>
      </Page>
    </>
  )
}

export function DeleteAccount() {
  const { setSession } = useApp()
  const nav = useNavigate()
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const remove = async () => {
    setLoading(true)
    await authService.deleteAccount()
    setSession(null)
    nav('/auth/login', { replace: true })
  }
  return (
    <>
      <PageHeader title="Delete account" />
      <Page className="py-8">
        <Card className="border-red-400/30 p-6">
          <AlertTriangle className="size-6 text-red-300 light:text-red-700" strokeWidth={1.5} />
          <h2 className="mt-4 text-lg font-semibold">This cannot be undone</h2>
          <ul className="mt-4 flex flex-col gap-2 text-sm leading-relaxed text-silver">
            <li>· Your community and matrimonial profiles will be permanently removed.</li>
            <li>· Family tree records you own will be deleted unless you transfer ownership first.</li>
            <li>· Messages you sent may remain visible to recipients as “Deleted member”.</li>
          </ul>
          <p className="mt-6 text-sm text-silver">
            Prefer a break? You can <span className="text-gold">deactivate your matrimonial profile</span> in Privacy instead.
          </p>
        </Card>
        <div className="mt-8 flex flex-col gap-5">
          <Field label='Type "DELETE" to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} autoCapitalize="characters" />
          <Button variant="danger" size="lg" block disabled={confirm !== 'DELETE'} loading={loading} onClick={remove}>
            Permanently delete my account
          </Button>
        </div>
      </Page>
    </>
  )
}
