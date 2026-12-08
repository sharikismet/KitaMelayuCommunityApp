import { CapturePhotoButton } from '@/components/ui/CapturePhotoButton'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Camera, Info, Trash2 } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { janazahService, type ArrangementStatus, type ContactInput, type Janazah, type JanazahContact, type JanazahInput } from '@/services/janazah'
import { DISTRICTS } from '@/data/districts'
import { fromIso, todayColombo, toColomboIso } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Field, TextArea } from '@/components/ui/Field'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { canModerate, InnaLillah } from './shared'
import {VenueLocationPicker} from '@/components/VenueLocationPicker'
import {validPosition} from '@/lib/osmMosques'
import { Check, Section, Segmented, Select } from '@/components/ui/FormBits'

type Mode = 'new' | 'edit' | 'correct'

type FormState = {
  deceased_name: string
  age: string
  residential_area: string
  district: string
  date_of_death: string
  family_details: string
  prayer_status: ArrangementStatus
  prayer_date: string
  prayer_clock: string
  prayer_note: string
  mosque: string
  mosque_location: string
  mosque_latitude: string
  mosque_longitude: string
  burial_status: ArrangementStatus
  burial_date: string
  burial_clock: string
  burial_note: string
  cemetery: string
  cemetery_location: string
  cemetery_latitude: string
  cemetery_longitude: string
  additional_info: string
  contact_name: string
  contact_phone: string
  contact_visibility: 'members' | 'staff'
}

const EMPTY: FormState = {
  deceased_name: '', age: '', residential_area: '', district: '', date_of_death: '', family_details: '',
  prayer_status: 'tba', prayer_date: '', prayer_clock: '', prayer_note: '', mosque: '', mosque_location: '', mosque_latitude: '', mosque_longitude: '',
  burial_status: 'tba', burial_date: '', burial_clock: '', burial_note: '', cemetery: '', cemetery_location: '', cemetery_latitude: '', cemetery_longitude: '',
  additional_info: '', contact_name: '', contact_phone: '', contact_visibility: 'members',
}

function fromRow(j: Janazah, c: JanazahContact | null): FormState {
  const p = fromIso(j.prayer_time)
  const b = fromIso(j.burial_time)
  return {
    deceased_name: j.deceased_name, age: j.age?.toString() ?? '', residential_area: j.residential_area ?? '', district: j.district,
    date_of_death: j.date_of_death, family_details: j.family_details ?? '',
    prayer_status: j.prayer_status, prayer_date: j.prayer_date ?? p.date, prayer_clock: p.time, prayer_note: j.prayer_note ?? '',
    mosque: j.mosque ?? '', mosque_location: j.mosque_location ?? '', mosque_latitude: j.mosque_latitude?.toString()??'', mosque_longitude: j.mosque_longitude?.toString()??'',
    burial_status: j.burial_status, burial_date: j.burial_date ?? b.date, burial_clock: b.time, burial_note: j.burial_note ?? '',
    cemetery: j.cemetery ?? '', cemetery_location: j.cemetery_location ?? '', cemetery_latitude: j.cemetery_latitude?.toString()??'', cemetery_longitude: j.cemetery_longitude?.toString()??'', additional_info: j.additional_info ?? '',
    contact_name: c?.contact_name ?? '', contact_phone: c?.contact_phone ?? '', contact_visibility: c?.visibility ?? 'members',
  }
}

const t = (s: string) => s.trim() || null

function toInput(f: FormState): JanazahInput {
  const known = (s: ArrangementStatus) => s !== 'tba'
  return {
    deceased_name: f.deceased_name.trim(),
    age: f.age ? Number(f.age) : null,
    residential_area: t(f.residential_area),
    district: f.district,
    date_of_death: f.date_of_death,
    family_details: t(f.family_details),
    prayer_status: f.prayer_status,
    prayer_date: known(f.prayer_status) ? f.prayer_date || null : null,
    prayer_time: known(f.prayer_status) && f.prayer_date && f.prayer_clock ? toColomboIso(f.prayer_date, f.prayer_clock) : null,
    prayer_note: t(f.prayer_note),
    mosque: t(f.mosque),
    mosque_location: t(f.mosque_location),
    mosque_latitude: f.mosque_latitude?Number(f.mosque_latitude):null,
    mosque_longitude: f.mosque_longitude?Number(f.mosque_longitude):null,
    burial_status: f.burial_status,
    burial_date: known(f.burial_status) ? f.burial_date || null : null,
    burial_time: known(f.burial_status) && f.burial_date && f.burial_clock ? toColomboIso(f.burial_date, f.burial_clock) : null,
    burial_note: t(f.burial_note),
    cemetery: t(f.cemetery),
    cemetery_location: t(f.cemetery_location),
    cemetery_latitude: f.cemetery_latitude?Number(f.cemetery_latitude):null,
    cemetery_longitude: f.cemetery_longitude?Number(f.cemetery_longitude):null,
    additional_info: t(f.additional_info),
  }
}

const toContact = (f: FormState): ContactInput => ({ contact_name: t(f.contact_name), contact_phone: t(f.contact_phone), visibility: f.contact_visibility })

function validate(f: FormState, mode: Mode) {
  const e: Partial<Record<keyof FormState | 'consent' | 'photo' | 'reason', string>> = {}
  if (f.deceased_name.trim().length < 2) e.deceased_name = 'Please enter the full name.'
  if (f.age && (!/^\d{1,3}$/.test(f.age) || Number(f.age) > 130)) e.age = 'Enter an age between 0 and 130, or leave blank.'
  if (!f.district) e.district = 'Please choose a district.'
  if (!f.date_of_death) e.date_of_death = 'Please enter the date of death.'
  else if (f.date_of_death > todayColombo()) e.date_of_death = 'The date cannot be in the future.'
  for (const k of ['prayer', 'burial'] as const) {
    const status = f[`${k}_status`]
    if (status === 'confirmed' && !f[`${k}_date`]) e[`${k}_date`] = 'Add the date, or mark as not yet known.'
    if (status === 'confirmed' && f[`${k}_date`] && !f[`${k}_clock`] && !f[`${k}_note`].trim()) e[`${k}_clock`] = 'Add a time or a note such as “After Asr”.'
    if (status !== 'tba' && f[`${k}_clock`] && !f[`${k}_date`]) e[`${k}_date`] = 'Add the date for this time.'
  }
  if (f.contact_phone && !/^\+?[0-9 ()-]{7,20}$/.test(f.contact_phone.trim())) e.contact_phone = 'Enter a valid phone number, e.g. +94 77 123 4567.'
  if (mode === 'correct') return e
  return e
}

export function JanazahForm({ mode }: { mode: Mode }) {
  return (
    <GuestGate title="Submit an announcement" body="Sign in as a member to submit a Janazah announcement for verification.">
      <JanazahFormInner mode={mode} />
    </GuestGate>
  )
}

function JanazahFormInner({ mode }: { mode: Mode }) {
  const { id } = useParams()
  const { session } = useApp()
  const nav = useNavigate()
  const toast = useToast()
  const userId = session?.user?.id ?? ''
  const staff = canModerate(session)
  const fileRef = useRef<HTMLInputElement>(null)

  const [original, setOriginal] = useState<{ row: Janazah; contact: JanazahContact | null } | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error' | 'denied'>(mode === 'new' ? 'ready' : 'loading')
  const [loadError, setLoadError] = useState<string>()
  const [f, setF] = useState<FormState>(EMPTY)
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [removePhoto, setRemovePhoto] = useState(false)
  const [photoConsent, setPhotoConsent] = useState(false)
  const [consent, setConsent] = useState(false)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string>()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (mode === 'new' || !id) return
    let alive = true
    ;(async () => {
      try {
        const row = await janazahService.get(id)
        if (!alive) return
        const owner = row?.submitted_by === userId
        if (!row || (mode === 'edit' && (!owner || row.status !== 'pending')) || (mode === 'correct' && (row.status !== 'approved' || (!owner && !staff)))) {
          return setLoadState('denied')
        }
        const contact = await janazahService.contact(row.id)
        setOriginal({ row, contact })
        setF(fromRow(row, contact))
        setConsent(row.family_consent)
        setPhotoConsent(row.photo_consent)
        if (row.photo_path) setPhotoPreview(await janazahService.photoUrl(row.photo_path))
        setLoadState('ready')
      } catch (e) {
        setLoadError((e as Error).message)
        setLoadState('error')
      }
    })()
    return () => {
      alive = false
    }
  }, [id, mode, userId, staff])

  const set = <K extends keyof FormState>(k: K) => (v: FormState[K]) => setF((s) => ({ ...s, [k]: v }))
  const input = (k: keyof FormState) => ({ value: f[k] as string, onChange: (e: { target: { value: string } }) => set(k)(e.target.value as never), error: errors[k] })

  const pickPhoto = (file: File | undefined) => {
    if (!file) return
    setPhoto(file)
    setRemovePhoto(false)
    setPhotoPreview(URL.createObjectURL(file))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const errs: Record<string, string> = { ...validate(f, mode) } as Record<string, string>
    const hasPhoto = !!photo || (!!original?.row.photo_path && !removePhoto)
    if (photo && !photoConsent) errs.photo = 'Please confirm the family has approved sharing this photograph.'
    if (mode !== 'correct' && !consent) errs.consent = 'Family consent is required before submitting.'
    if (mode === 'correct' && reason.trim().length < 5) errs.reason = 'Please describe what is being corrected.'
    setErrors(errs)
    setFormError(Object.keys(errs).length ? 'Please review the highlighted fields.' : undefined)
    if (Object.keys(errs).length) return
    setSaving(true)
    try {
      if (mode === 'new') {
        const row = await janazahService.submit(userId, toInput(f), toContact(f), photo)
        toast('Submitted for verification')
        nav(`/janazah/${row.id}`, { replace: true })
      } else if (mode === 'edit' && original) {
        await janazahService.updatePending(userId, original.row, toInput(f), toContact(f), { file: photo, remove: removePhoto || !hasPhoto })
        toast(original.row.changes_requested ? 'Resubmitted for review' : 'Submission updated')
        nav(`/janazah/${original.row.id}`, { replace: true })
      } else if (mode === 'correct' && original) {
        const before = { ...toInput(fromRow(original.row, original.contact)), ...toContact(fromRow(original.row, original.contact)) }
        const after = { ...toInput(f), ...toContact(f) }
        const changes: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(after)) {
          if (JSON.stringify(v) !== JSON.stringify(before[k as keyof typeof before])) changes[k === 'visibility' ? 'contact_visibility' : k] = v
        }
        for(const venue of ['mosque','cemetery'] as const){
          const lat=`${venue}_latitude` as const,lng=`${venue}_longitude` as const
          if(lat in changes||lng in changes){changes[lat]=after[lat];changes[lng]=after[lng]}
        }
        if (removePhoto && original.row.photo_path && !photo) changes.photo_path = null
        if (!Object.keys(changes).length && !photo) {
          setSaving(false)
          return setFormError('No changes to submit.')
        }
        const result = await janazahService.requestCorrection(userId, original.row.id, changes, reason.trim(), photo)
        toast(result === 'applied' ? 'Correction published' : 'Correction sent for review')
        nav(`/janazah/${original.row.id}`, { replace: true })
      }
    } catch (err) {
      setFormError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const title = mode === 'new' ? 'Submit announcement' : mode === 'edit' ? 'Edit submission' : staff && original?.row.submitted_by !== userId ? 'Correct announcement' : 'Request a correction'

  if (loadState === 'loading')
    return (
      <>
        <PageHeader title={title} />
        <Page className="space-y-4 py-8">
          <Skeleton className="h-48 rounded-card" />
          <Skeleton className="h-48 rounded-card" />
        </Page>
      </>
    )
  if (loadState === 'error' || loadState === 'denied')
    return (
      <>
        <PageHeader title={title} />
        <Page className="py-8">
          {loadState === 'error' ? (
            <ErrorState message={loadError} />
          ) : (
            <EmptyState title="This announcement cannot be changed here" body="Only the submitting family member can edit a pending submission, and published announcements are changed through correction requests." action={<Link to="/janazah"><Button variant="outline">Back to Janazah</Button></Link>} />
          )}
        </Page>
      </>
    )

  return (
    <>
      <PageHeader title={title} />
      <Page className="py-8">
        <form onSubmit={submit} noValidate className="flex flex-col gap-8 pb-16">
          <div className="text-center">
            <InnaLillah />
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-silver">
              {mode === 'correct'
                ? staff && original?.row.submitted_by !== userId
                  ? 'As a reviewer, your correction is published immediately and recorded in the announcement history.'
                  : 'Corrections are checked by a reviewer before they appear publicly.'
                : 'Announcements are published only after a moderator or verified representative confirms them. Leave anything you are unsure of blank.'}
            </p>
          </div>
          {original?.row.changes_requested && original.row.moderator_note && (
            <Card className="border-red-400/30 p-4 text-sm">
              <span className="font-medium">Reviewer’s note:</span> <span className="text-silver">{original.row.moderator_note}</span>
            </Card>
          )}

          <Section title="The deceased">
            <Field label="Full name of the deceased" maxLength={150} autoComplete="off" {...input('deceased_name')} />
            <div className="grid grid-cols-2 gap-4">
              <Field label="Age (optional)" inputMode="numeric" maxLength={3} {...input('age')} onChange={(e) => set('age')(e.target.value.replace(/\D/g, ''))} />
              <Field label="Date of death" type="date" max={todayColombo()} {...input('date_of_death')} />
            </div>
            <Field label="Residential area" maxLength={120} placeholder="e.g. Slave Island" {...input('residential_area')} />
            <Select label="District" value={f.district} onChange={set('district')} error={errors.district} options={DISTRICTS as unknown as string[]} placeholder="Choose a district" />
            <div>
              <p className="mb-2 text-[0.72rem] font-medium uppercase tracking-[0.16em] text-silver">Photograph (optional)</p>
              <div className="flex items-center gap-4">
                {photoPreview && !removePhoto ? (
                  <img src={photoPreview} alt="" className="size-20 rounded-full border border-gold/40 object-cover" />
                ) : (
                  <div className="grid size-20 place-items-center rounded-full border border-dashed border-gunmetal text-silver">
                    <Camera className="size-5" strokeWidth={1.4} />
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
                  <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                    {photoPreview && !removePhoto ? 'Replace from gallery' : 'Choose from gallery'}
                  </Button>
                  <CapturePhotoButton disabled={saving} onPhoto={pickPhoto}/>
                  {photoPreview && !removePhoto && (
                    <Button type="button" size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => { setPhoto(null); setRemovePhoto(true) }}>
                      Remove
                    </Button>
                  )}
                </div>
              </div>
              {photo && (
                <Check checked={photoConsent} onChange={setPhotoConsent} error={errors.photo}>
                  The family has approved sharing this photograph publicly.
                </Check>
              )}
              <p className="mt-2 text-xs text-silver">Photographs stay private until a reviewer approves them.</p>
            </div>
            <TextArea label="Family details (where authorised)" value={f.family_details} onChange={set('family_details')} rows={3} placeholder="e.g. Beloved husband of …, father of …" />
          </Section>

          <Arrangement
            title="Janazah prayer"
            prefix="prayer"
            f={f}
            set={set}
            errors={errors}
            placeLabel="Mosque name"
            placeKey="mosque"
            locationKey="mosque_location"
            notePlaceholder="e.g. After Asr prayer"
          />
          <Arrangement
            title="Burial"
            prefix="burial"
            f={f}
            set={set}
            errors={errors}
            placeLabel="Cemetery name"
            placeKey="cemetery"
            locationKey="cemetery_location"
            notePlaceholder="e.g. Immediately after the Janazah prayer"
          />

          <Section title="Family contact (optional)" hint="Shown only to signed-in members, never to guests. Choose “Reviewers only” to keep it private.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Contact name" maxLength={120} {...input('contact_name')} />
              <Field label="Contact number" type="tel" inputMode="tel" placeholder="+94 77 123 4567" {...input('contact_phone')} />
            </div>
            <Segmented
              label="Who can see this number"
              value={f.contact_visibility}
              onChange={(v) => set('contact_visibility')(v as 'members' | 'staff')}
              options={[
                ['members', 'Members'],
                ['staff', 'Reviewers only'],
              ]}
            />
          </Section>

          <Section title="Additional information">
            <TextArea label="Additional funeral information (optional)" value={f.additional_info} onChange={set('additional_info')} rows={3} />
          </Section>

          {mode === 'correct' ? (
            <div>
              <TextArea label="What is being corrected, and why?" value={reason} onChange={setReason} rows={3} />
              {errors.reason && <p className="mt-1.5 text-xs text-red-300 light:text-red-700">{errors.reason}</p>}
            </div>
          ) : (
            <Check checked={consent} onChange={setConsent} error={errors.consent}>
              I confirm the family of the deceased has consented to this announcement, and the details are accurate to the best of my knowledge.
            </Check>
          )}

          {formError && (
            <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">
              {formError}
            </p>
          )}
          <Button type="submit" size="lg" block loading={saving}>
            {mode === 'new' ? 'Submit for verification' : mode === 'edit' ? (original?.row.changes_requested ? 'Resubmit for review' : 'Save changes') : staff && original?.row.submitted_by !== userId ? 'Publish correction' : 'Send correction for review'}
          </Button>
        </form>
      </Page>
    </>
  )
}

function Arrangement({
  title,
  prefix,
  f,
  set,
  errors,
  placeLabel,
  placeKey,
  locationKey,
  notePlaceholder,
}: {
  title: string
  prefix: 'prayer' | 'burial'
  f: FormState
  set: <K extends keyof FormState>(k: K) => (v: FormState[K]) => void
  errors: Record<string, string>
  placeLabel: string
  placeKey: 'mosque' | 'cemetery'
  locationKey: 'mosque_location' | 'cemetery_location'
  notePlaceholder: string
}) {
  const status = f[`${prefix}_status`]
  return (
    <Section title={title}>
      <Segmented
        label="Arrangements"
        value={status}
        onChange={(v) => set(`${prefix}_status`)(v as ArrangementStatus)}
        options={[
          ['confirmed', 'Confirmed'],
          ['tentative', 'To be confirmed'],
          ['tba', 'Not yet known'],
        ]}
      />
      {status === 'tba' ? (
        <p className="flex items-start gap-2 text-xs leading-relaxed text-silver">
          <Info className="mt-0.5 size-3.5 shrink-0 text-gold" /> The announcement will show “To be announced”. You can request a correction once details are known.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Date" type="date" value={f[`${prefix}_date`]} onChange={(e) => set(`${prefix}_date`)(e.target.value)} error={errors[`${prefix}_date`]} />
          <Field label="Time (Sri Lanka)" type="time" value={f[`${prefix}_clock`]} onChange={(e) => set(`${prefix}_clock`)(e.target.value)} error={errors[`${prefix}_clock`]} />
        </div>
      )}
      <Field label="Note (optional)" maxLength={200} placeholder={notePlaceholder} value={f[`${prefix}_note`]} onChange={(e) => set(`${prefix}_note`)(e.target.value)} />
      <Field label={placeLabel} maxLength={150} value={f[placeKey]} onChange={(e) => set(placeKey)(e.target.value)} />
      <VenueLocationPicker selectMosque={placeKey==='mosque'} label={placeKey==='mosque'?'Prayer venue location':'Burial venue location'} value={f[`${placeKey}_latitude`]&&f[`${placeKey}_longitude`]?validPosition(Number(f[`${placeKey}_latitude`]),Number(f[`${placeKey}_longitude`])):null} onChange={(p,details)=>{set(`${placeKey}_latitude`)(p?p.lat.toFixed(6):'');set(`${placeKey}_longitude`)(p?p.lng.toFixed(6):'');if(details){set(placeKey)(details.name.slice(0,150));set(locationKey)(details.address.slice(0,300))}}}/>
      <p className="text-xs text-silver">{placeKey==='mosque'?'Search nearby mosques on the map and confirm a marker to fill the name and available address. If no address is listed, enter it yourself.':'Drop a pin at the burial ground and enter its name and address manually.'} These details appear on the downloaded card.</p>
      <Field label="Location or address (for directions)" maxLength={300} placeholder="Street, town, or a Google Maps link" value={f[locationKey]} onChange={(e) => set(locationKey)(e.target.value)} />
    </Section>
  )
}
