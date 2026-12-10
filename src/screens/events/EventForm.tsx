import { DEFAULT_PHONE, hasOptionalPhone, validPhone, optionalPhone } from '@/lib/registration'
import { CapturePhotoButton } from '@/components/ui/CapturePhotoButton'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Camera } from 'lucide-react'
import {VenueLocationPicker} from '@/components/VenueLocationPicker'
import {mapUrlPosition,positionMapUrl} from '@/lib/venueMaps'
import { useApp } from '@/app/AppContext'
import { eventService, CATEGORIES, type EventInput, type KitaEvent } from '@/services/events'
import { associationService, canOrganize, type Association } from '@/services/associations'
import { DISTRICTS } from '@/data/districts'
import { useMedia } from '@/hooks/useMedia'
import { uploadMedia, removeMedia } from '@/lib/media'
import { fromIso, todayColombo, toColomboIso } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { ChoiceCards } from '@/components/ui/ChoiceCards'
import { Check, Section, Select } from '@/components/ui/FormBits'
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'

type F = {
  association_id: string
  title: string
  description: string
  category: string
  district: string
  venue: string
  maps_url: string
  start_date: string
  start_time: string
  end_date: string
  end_time: string
  registration_mode: 'rsvp' | 'external' | 'open'
  external_url: string
  deadline_date: string
  deadline_time: string
  capacity: string
  contact_name: string
  contact_phone: string
  contact_email: string
  visibility: 'public' | 'members'
}

const EMPTY: F = {
  association_id: '', title: '', description: '', category: '', district: '', venue: '', maps_url: '',
  start_date: '', start_time: '', end_date: '', end_time: '', registration_mode: 'rsvp', external_url: '',
  deadline_date: '', deadline_time: '', capacity: '', contact_name: '', contact_phone: DEFAULT_PHONE, contact_email: '', visibility: 'public',
}

function fromEvent(e: KitaEvent): F {
  const s = fromIso(e.starts_at)
  const en = fromIso(e.end_at)
  const d = fromIso(e.registration_deadline)
  return {
    association_id: e.association_id, title: e.title, description: e.description ?? '', category: e.category, district: e.district ?? '',
    venue: e.venue ?? '', maps_url: e.maps_url ?? '', start_date: s.date, start_time: s.time, end_date: en.date, end_time: en.time,
    registration_mode: e.registration_mode, external_url: e.external_url ?? '', deadline_date: d.date, deadline_time: d.time,
    capacity: e.capacity?.toString() ?? '', contact_name: e.contact_name ?? '', contact_phone: e.contact_phone || DEFAULT_PHONE, contact_email: e.contact_email ?? '',
    visibility: e.visibility,
  }
}

const t = (s: string) => s.trim() || null

export function EventForm({ mode }: { mode: 'new' | 'edit' }) {
  return (
    <GuestGate title="Create an event" body="Sign in as an officer of a verified organisation to create events.">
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
  const fileRef = useRef<HTMLInputElement>(null)
  const [orgs, setOrgs] = useState<Association[] | null>(null)
  const [existing, setExisting] = useState<KitaEvent | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'denied' | 'error'>('loading')
  const [loadError, setLoadError] = useState<string>()
  const [f, setF] = useState<F>(EMPTY)
  const [cover, setCover] = useState<File | null>(null)
  const [coverPreview, setCoverPreview] = useState<string | null>(null)
  const [contactOk, setContactOk] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const existingCover = useMedia([existing?.cover_path])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const mine = await associationService.mine(uid)
        const allowed = mine.filter((m) => m.membership.status === 'active' && canOrganize(m.membership.role) && m.association.status === 'approved').map((m) => m.association)
        if (!alive) return
        setOrgs(allowed)
        if (mode === 'edit' && id) {
          const e = await eventService.get(id)
          if (!alive) return
          if (!e || !allowed.some((a) => a.id === e.association_id) || !['pending', 'approved'].includes(e.status)) return setState('denied')
          setExisting(e)
          setF(fromEvent(e))
          setContactOk(!!(e.contact_name || e.contact_phone || e.contact_email))
        } else {
          if (!allowed.length) return setState('denied')
          setF((s) => ({ ...s, association_id: allowed.length === 1 ? allowed[0].id : '' }))
        }
        setState('ready')
      } catch (e) {
        if (!alive) return
        setLoadError((e as Error).message)
        setState('error')
      }
    })()
    return () => {
      alive = false
    }
  }, [uid, id, mode])

  useEffect(()=>()=>{if(coverPreview) URL.revokeObjectURL(coverPreview)},[coverPreview])
  const set = <K extends keyof F>(k: K) => (v: F[K]) => {
    if(k==='contact_name'||k==='contact_phone'||k==='contact_email')setContactOk(false)
    setF(s=>({...s,[k]:v}))
  }
  const field = (k: keyof F) => ({ value: f[k] as string, onChange: (e: { target: { value: string } }) => set(k)(e.target.value as never), error: errors[k] })

  const validate = () => {
    const e: Record<string, string> = {}
    if (!f.association_id) e.association_id = 'Choose the organising association.'
    if (f.title.trim().length < 3) e.title = 'Please give the event a title.'
    if (!f.category) e.category = 'Choose a category.'
    if (!f.start_date || !f.start_time) e.start_date = 'Add the start date and time.'
    const start = f.start_date && f.start_time ? new Date(toColomboIso(f.start_date, f.start_time)) : null
    if (start && mode === 'new' && start.getTime() < Date.now()) e.start_date = 'The event must start in the future.'
    if ((f.end_date && !f.end_time) || (!f.end_date && f.end_time)) e.end_date = 'Add both the end date and time, or leave both blank.'
    const end = f.end_date && f.end_time ? new Date(toColomboIso(f.end_date, f.end_time)) : null
    if (start && end && end < start) e.end_date = 'The event cannot end before it starts.'
    const deadline = f.deadline_date ? new Date(toColomboIso(f.deadline_date, f.deadline_time || '23:59')) : null
    if (f.registration_mode==='rsvp' && deadline && start && deadline > (end ?? start)) e.deadline_date = 'Registration must close before the event ends.'
    if (f.registration_mode==='rsvp' && f.capacity && (!/^\d+$/.test(f.capacity) || Number(f.capacity) < 1)) e.capacity = 'Enter a whole number, or leave blank for unlimited.'
    if (f.registration_mode==='rsvp' && existing && f.capacity && Number(f.capacity) < existing.confirmed_count) e.capacity = `There are already ${existing.confirmed_count} confirmed registrations.`
    if (f.registration_mode === 'external' && !/^https:\/\//i.test(f.external_url.trim())) e.external_url = 'Add a secure (https://) registration link.'
    if (f.maps_url && !/^https:\/\//i.test(f.maps_url.trim())) e.maps_url = 'Use a full https:// Google Maps link.'
    if (hasOptionalPhone(f.contact_phone) && !validPhone(f.contact_phone)) e.contact_phone = 'Enter a valid phone number.'
    if (f.contact_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.contact_email.trim())) e.contact_email = 'Enter a valid email address.'
    if ((f.contact_name || hasOptionalPhone(f.contact_phone) || f.contact_email) && !contactOk) e.contact = 'Confirm these contact details are approved for publication.'
    return e
  }

  const toInput = (): EventInput => ({
    association_id: f.association_id,
    title: f.title.trim(),
    description: t(f.description),
    category: f.category as EventInput['category'],
    starts_at: toColomboIso(f.start_date, f.start_time),
    end_at: f.end_date && f.end_time ? toColomboIso(f.end_date, f.end_time) : null,
    district: f.district || null,
    venue: t(f.venue),
    maps_url: t(f.maps_url),
    registration_mode: f.registration_mode,
    external_url: f.registration_mode === 'external' ? t(f.external_url) : null,
    registration_deadline: f.registration_mode === 'rsvp' && f.deadline_date ? toColomboIso(f.deadline_date, f.deadline_time || '23:59') : null,
    capacity: f.registration_mode === 'rsvp' && f.capacity ? Number(f.capacity) : null,
    contact_name: t(f.contact_name),
    contact_phone: optionalPhone(f.contact_phone),
    contact_email: t(f.contact_email),
    visibility: f.visibility,
  })

  const [intent, setIntent] = useState<'draft' | 'publish'>('draft')
  const isDraft = mode === 'new' || existing?.status === 'pending'

  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    const publish = isDraft && intent === 'publish'
    const errs = validate()
    setErrors(errs)
    setFormError(Object.keys(errs).length ? 'Please review the highlighted fields.' : undefined)
    if (Object.keys(errs).length) return
    setSaving(true)
    try {
      if (mode === 'new') {
        let e = await eventService.create(toInput(), uid)
        if (cover) {
          const path = await uploadMedia(`events/${e.id}`, cover)
          e = await eventService.update(e.id, { cover_path: path })
        }
        if (publish) {
          try {
            await eventService.publish(e.id)
            toast('Event published')
          } catch (err) {
            toast(`Saved as a draft — not yet published: ${(err as Error).message}`)
          }
        } else toast('Draft saved — preview it, then publish when ready')
        nav(`/events/${e.id}`, { replace: true })
      } else if (existing) {
        const { association_id: _ignored, ...patch } = toInput()
        let cover_path = existing.cover_path
        if (cover) cover_path = await uploadMedia(`events/${existing.id}`, cover)
        await eventService.update(existing.id, { ...patch, cover_path })
        if (cover && existing.cover_path) await removeMedia([existing.cover_path])
        if (publish) {
          await eventService.publish(existing.id)
          toast('Event published')
        } else toast(isDraft ? 'Draft saved' : 'Event updated')
        nav(`/events/${existing.id}`, { replace: true })
      }
    } catch (err) {
      setFormError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const title = mode === 'new' ? 'Create event' : 'Edit event'
  if (state === 'loading')
    return (
      <>
        <PageHeader title={title} />
        <Page className="space-y-4 py-8">
          <Skeleton className="h-64 rounded-card" />
        </Page>
      </>
    )
  if (state !== 'ready')
    return (
      <>
        <PageHeader title={title} />
        <Page className="py-8">
          {state === 'error' ? (
            <ErrorState message={loadError} />
          ) : (
            <EmptyState
              title={mode === 'new' ? 'Organiser access required' : 'This event cannot be edited'}
              body={mode === 'new' ? 'Events are created by the owner, president or an event organiser of a verified organisation.' : 'Only the owner, president or an event organiser of this organisation can edit its events.'}
              action={
                <Link to="/associations">
                  <Button variant="outline">Browse associations</Button>
                </Link>
              }
            />
          )}
        </Page>
      </>
    )

  return (
    <>
      <PageHeader title={title} />
      <Page className="py-8">
        <form onSubmit={submit} noValidate className="flex flex-col gap-8 pb-16">
          <p className="text-xs leading-relaxed text-silver">
            {isDraft
              ? 'Save a draft to preview it and review it with your fellow officers, or publish it straight away. Published events appear in Kita Events immediately and your followers and members are notified.'
              : 'Changes to the date, time or venue of a published event notify everyone registered.'}{' '}
            Times are in Sri Lanka time.
          </p>

          <Section title="The event">
            {mode === 'new' ? (
              <Select label="Organising association" value={f.association_id} onChange={set('association_id')} error={errors.association_id} options={(orgs ?? []).map((o) => o.id)} placeholder="Choose an association" labels={Object.fromEntries((orgs ?? []).map((o) => [o.id, o.name]))} />
            ) : (
              <p className="text-sm text-silver">
                Organised by <span className="text-pearl">{existing?.association?.name}</span>
              </p>
            )}
            <Field label="Event title" maxLength={150} {...field('title')} />
            <ChoiceCards label="Category" value={f.category} onChange={set('category')} error={errors.category} options={CATEGORIES.map(c=>[c.id,c.label])} />
            <TextArea label="Description" value={f.description} onChange={set('description')} rows={5} />
            <div>
              <p className="mb-2 text-[0.72rem] font-medium uppercase tracking-[0.16em] text-silver">Cover photograph</p>
              <button type="button" onClick={() => fileRef.current?.click()} className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden rounded-card border border-dashed border-gunmetal bg-graphite text-silver hover:border-gold/40">
                {coverPreview || existingCover[existing?.cover_path ?? ''] ? (
                  <img src={coverPreview ?? existingCover[existing!.cover_path!]} alt="" className="absolute inset-0 h-full w-full object-cover" />
                ) : (
                  <span className="flex flex-col items-center gap-2 text-xs">
                    <Camera className="size-5" strokeWidth={1.4} /> Add a cover photograph
                  </span>
                )}
              </button>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) { setCover(file); setCoverPreview(URL.createObjectURL(file)) } }} />
              <div className="mt-2"><CapturePhotoButton onPhoto={file=>{setCover(file);setCoverPreview(URL.createObjectURL(file))}} label="Take cover photo"/></div>
            </div>
          </Section>

          <Section title="When & where">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Start date" type="date" min={mode === 'new' ? todayColombo() : undefined} {...field('start_date')} />
              <Field label="Start time" type="time" {...field('start_time')} />
              <Field label="End date (optional)" type="date" {...field('end_date')} />
              <Field label="End time" type="time" {...field('end_time')} />
            </div>
            <Select label="District" value={f.district} onChange={set('district')} options={DISTRICTS as unknown as string[]} placeholder="Choose a district" />
            <Field label="Venue" maxLength={150} placeholder="e.g. BMICH, Colombo 07" {...field('venue')} />
            <VenueLocationPicker label="Event venue location" value={mapUrlPosition(f.maps_url)} onChange={p=>set('maps_url')(p?positionMapUrl(p):'')}/>
            <Field label="Google Maps link (optional)" type="url" placeholder="https://maps.app.goo.gl/…" {...field('maps_url')} />
          </Section>

          <Section title="Admission">
            <ChoiceCards
              label="Registration"
              value={f.registration_mode}
              onChange={(v) => set('registration_mode')(v as F['registration_mode'])}
              options={[
                ['rsvp', 'Free registration'],
                ['external', 'External tickets'],
                ['open', 'No registration'],
              ]}
            />
            {f.registration_mode === 'rsvp' && (
              <>
                <Field label="Maximum attendance (optional)" inputMode="numeric" placeholder="Unlimited" {...field('capacity')} onChange={(e) => set('capacity')(e.target.value.replace(/\D/g, ''))} hint="When full, members can join a waiting list." />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Registration closes (optional)" type="date" {...field('deadline_date')} />
                  <Field label="At" type="time" {...field('deadline_time')} />
                </div>
              </>
            )}
            {f.registration_mode === 'external' && (
              <Field label="External registration or payment link" type="url" placeholder="https://" {...field('external_url')} hint="Kita Melayu does not process payments; attendees are sent to this page." />
            )}
            <ChoiceCards
              label="Who can see this event"
              value={f.visibility}
              onChange={(v) => set('visibility')(v as F['visibility'])}
              options={[
                ['public', 'Everyone'],
                ['members', 'Kita members only'],
              ]}
            />
          </Section>

          <Section title="Public contact (optional)" hint="Shown on the event page to everyone who can see the event.">
            <Field label="Contact name" maxLength={120} {...field('contact_name')} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Phone" type="tel" inputMode="tel" {...field('contact_phone')} />
              <Field label="Email" type="email" {...field('contact_email')} />
            </div>
            {(f.contact_name || hasOptionalPhone(f.contact_phone) || f.contact_email) && (
              <Check checked={contactOk} onChange={setContactOk} error={errors.contact}>
                The person named has approved publishing these contact details.
              </Check>
            )}
          </Section>

          {formError && (
            <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">
              {formError}
            </p>
          )}
          {isDraft ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Button type="submit" size="lg" variant="outline" block loading={saving && intent === 'draft'} disabled={saving} onClick={() => setIntent('draft')}>
                Save draft
              </Button>
              <Button type="submit" size="lg" block loading={saving && intent === 'publish'} disabled={saving} onClick={() => setIntent('publish')}>
                {mode === 'new' ? 'Publish now' : 'Save & publish'}
              </Button>
            </div>
          ) : (
            <Button type="submit" size="lg" block loading={saving}>
              Save changes
            </Button>
          )}
        </form>
      </Page>
    </>
  )
}
