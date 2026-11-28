import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Camera } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { associationService, canManage, type Association, type AssociationInput } from '@/services/associations'
import { DISTRICTS } from '@/data/districts'
import { useMedia } from '@/hooks/useMedia'
import { removeMedia, uploadMedia } from '@/lib/media'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Section, Select } from '@/components/ui/FormBits'
import { EmptyState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { AssocCover, AssocLogo } from './shared'

type F = { name: string; district: string; founded_year: string; description: string; history: string; contact_email: string; contact_phone: string; website: string }
const EMPTY: F = { name: '', district: '', founded_year: '', description: '', history: '', contact_email: '', contact_phone: '', website: '' }
const t = (s: string) => s.trim() || null

export function AssociationForm({ mode }: { mode: 'new' | 'edit' }) {
  return (
    <GuestGate title="Register an association" body="Sign in to register your association for verification.">
      <Inner mode={mode} />
    </GuestGate>
  )
}

function Inner({ mode }: { mode: 'new' | 'edit' }) {
  const { id } = useParams()
  const { session } = useApp()
  const nav = useNavigate()
  const toast = useToast()
  const uid = session?.user?.id ?? ''
  const logoRef = useRef<HTMLInputElement>(null)
  const coverRef = useRef<HTMLInputElement>(null)
  const [existing, setExisting] = useState<Association | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'denied'>(mode === 'new' ? 'ready' : 'loading')
  const [f, setF] = useState<F>(EMPTY)
  const [logo, setLogo] = useState<File | null>(null)
  const [cover, setCover] = useState<File | null>(null)
  const [preview, setPreview] = useState<{ logo?: string; cover?: string }>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const media = useMedia([existing?.logo_path, existing?.cover_path])

  useEffect(() => {
    if (mode !== 'edit' || !id) return
    ;(async () => {
      const [a, m] = await Promise.all([associationService.get(id), associationService.membership(id, uid)])
      if (!a || !m || m.status !== 'active' || !canManage(m.role) || a.status === 'rejected') return setState('denied')
      setExisting(a)
      setF({ name: a.name, district: a.district ?? '', founded_year: a.founded_year?.toString() ?? '', description: a.description ?? '', history: a.history ?? '', contact_email: a.contact_email ?? '', contact_phone: a.contact_phone ?? '', website: a.website ?? '' })
      setState('ready')
    })().catch(() => setState('denied'))
  }, [mode, id, uid])

  const field = (k: keyof F) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value })), error: errors[k] })

  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    const e: Record<string, string> = {}
    if (f.name.trim().length < 3) e.name = 'Enter the full name of the association.'
    if (!f.district) e.district = 'Choose the district where the association is based.'
    if (f.founded_year && !/^\d{4}$/.test(f.founded_year)) e.founded_year = 'Enter a four-digit year.'
    if (f.contact_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.contact_email.trim())) e.contact_email = 'Enter a valid email address.'
    if (f.contact_phone && !/^\+?[0-9 ()-]{7,20}$/.test(f.contact_phone.trim())) e.contact_phone = 'Enter a valid phone number.'
    if (f.website && !/^https?:\/\//i.test(f.website.trim())) e.website = 'Start the address with https://'
    if (mode === 'new' && f.description.trim().length < 20) e.description = 'Please describe the association (at least a sentence or two).'
    setErrors(e)
    setFormError(Object.keys(e).length ? 'Please review the highlighted fields.' : undefined)
    if (Object.keys(e).length) return
    const input: AssociationInput = {
      name: f.name.trim(),
      district: f.district || null,
      founded_year: f.founded_year ? Number(f.founded_year) : null,
      description: t(f.description),
      history: t(f.history),
      contact_email: t(f.contact_email),
      contact_phone: t(f.contact_phone),
      website: t(f.website),
    }
    setSaving(true)
    try {
      const a = mode === 'new' ? await associationService.register(input, uid) : await associationService.update(existing!.id, input)
      const patch: { logo_path?: string; cover_path?: string } = {}
      if (logo) patch.logo_path = await uploadMedia(`associations/${a.id}`, logo)
      if (cover) patch.cover_path = await uploadMedia(`associations/${a.id}`, cover)
      if (Object.keys(patch).length) {
        await associationService.update(a.id, patch)
        await removeMedia([logo ? existing?.logo_path : null, cover ? existing?.cover_path : null])
      }
      toast(mode === 'new' ? 'Submitted for verification' : 'Profile updated')
      nav(`/associations/${a.id}`, { replace: true })
    } catch (err) {
      setFormError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const title = mode === 'new' ? 'Register an association' : 'Edit association'
  if (state === 'loading')
    return (
      <>
        <PageHeader title={title} />
        <Page className="py-8">
          <Skeleton className="h-64 rounded-card" />
        </Page>
      </>
    )
  if (state === 'denied')
    return (
      <>
        <PageHeader title={title} />
        <Page className="py-8">
          <EmptyState title="Managers only" body="Only the owner, president or secretary can edit the association profile." action={<Link to="/associations"><Button variant="outline">Back</Button></Link>} />
        </Page>
      </>
    )

  return (
    <>
      <PageHeader title={title} />
      <Page className="py-8">
        <form onSubmit={submit} noValidate className="flex flex-col gap-8 pb-16">
          {mode === 'new' && <p className="text-xs leading-relaxed text-silver">A Kita administrator will review your registration before the association appears publicly. You will become its owner and can then invite members and appoint officers.</p>}
          <div className="overflow-hidden rounded-card border border-gunmetal">
            <button type="button" onClick={() => coverRef.current?.click()} className="relative block h-36 w-full" aria-label="Choose cover photograph">
              <AssocCover url={preview.cover ?? media[existing?.cover_path ?? '']} className="h-full" />
              <span className="absolute bottom-3 right-3 flex items-center gap-1 rounded-pill bg-black/60 px-3 py-1.5 text-[0.65rem] text-[#E5E5E5] backdrop-blur">
                <Camera className="size-3" /> Cover
              </span>
            </button>
            <div className="flex items-center gap-4 bg-carbon p-4">
              <button type="button" onClick={() => logoRef.current?.click()} aria-label="Choose logo">
                <AssocLogo a={{ name: f.name }} url={preview.logo ?? media[existing?.logo_path ?? '']} size={64} />
              </button>
              <p className="text-xs text-silver">Tap to add a logo and cover photograph.</p>
            </div>
            <input ref={logoRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const x = e.target.files?.[0]; if (x) { setLogo(x); setPreview((p) => ({ ...p, logo: URL.createObjectURL(x) })) } }} />
            <input ref={coverRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const x = e.target.files?.[0]; if (x) { setCover(x); setPreview((p) => ({ ...p, cover: URL.createObjectURL(x) })) } }} />
          </div>

          <Section title="Profile">
            <Field label="Association name" maxLength={150} {...field('name')} />
            <div className="grid grid-cols-2 gap-4">
              <Select label="District" value={f.district} onChange={(v) => setF((s) => ({ ...s, district: v }))} error={errors.district} options={DISTRICTS as unknown as string[]} placeholder="Choose" />
              <Field label="Founded (year)" inputMode="numeric" maxLength={4} {...field('founded_year')} />
            </div>
            <TextArea label="Description" value={f.description} onChange={(v) => setF((s) => ({ ...s, description: v }))} rows={4} />
            {errors.description && <p className="-mt-3 text-xs text-red-300 light:text-red-700">{errors.description}</p>}
            <TextArea label="History (optional)" value={f.history} onChange={(v) => setF((s) => ({ ...s, history: v }))} rows={5} />
          </Section>

          <Section title="Public contact" hint="Shown on the association profile to everyone.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email" type="email" {...field('contact_email')} />
              <Field label="Phone" type="tel" {...field('contact_phone')} />
            </div>
            <Field label="Website" type="url" placeholder="https://" {...field('website')} />
          </Section>

          {formError && (
            <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">
              {formError}
            </p>
          )}
          <Button type="submit" size="lg" block loading={saving}>
            {mode === 'new' ? 'Submit for verification' : 'Save changes'}
          </Button>
        </form>
      </Page>
    </>
  )
}
