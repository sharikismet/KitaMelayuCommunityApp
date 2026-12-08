import { combineIdSides } from '@/lib/idDocument'
import { useRef, useState } from 'react'
import { BadgeCheck, Clock, FileUp, ShieldCheck } from 'lucide-react'
import { DOCUMENT_TYPES } from '@/data/matrimony'
import { matrimonyService, type MyMatrimonyProfile } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { relative } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Check, Select } from '@/components/ui/FormBits'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { NeedsProfile } from './Gate'
import { PrivacyNote } from './shared'
import { VerificationRecords } from './Review'

/**
 * Identity and adult-age verification by an authorised Kita reviewer. Never simulated: only a
 * reviewer's recorded decision sets "verified". In-person checks are preferred and collect nothing.
 */
export function VerificationPanel({ profile, onChanged }: { profile: MyMatrimonyProfile; onChanged: () => void }) {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const backInput = useRef<HTMLInputElement>(null)
  const [type, setType] = useState('nic')
  const [file, setFile] = useState<File | null>(null)
  const [back,setBack]=useState<File|null>(null)
  const twoSided=type==='nic'||type==='driving_licence'
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const v = useAsync(() => matrimonyService.myVerification(), [profile.identity_status, profile.adult_verified_at])
  const docs = useAsync(() => matrimonyService.documentsEnabled().catch(() => false), [])
  const verified = profile.identity_status === 'verified' && !!profile.adult_verified_at
  const pending = profile.identity_status === 'pending'

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true)
    try {
      await fn()
      toast(msg)
      setFile(null)
      setBack(null)
      setConsent(false)
      onChanged()
      v.reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Card gold={verified} className="p-5">
        <p className="flex items-center gap-2 text-sm font-medium">
          {verified ? <BadgeCheck className="size-4 text-gold" /> : pending ? <Clock className="size-4 text-gold" /> : <ShieldCheck className="size-4 text-silver" />}
          {verified ? 'Identity and age verified' : pending ? (v.data?.method === 'in_person' ? 'In-person verification requested' : 'Awaiting reviewer') : profile.identity_status === 'rejected' ? 'Verification not completed' : 'Not yet verified'}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-silver">
          {verified
            ? `An authorised Kita reviewer verified your identity and that you are 18 or over${profile.identity_method === 'in_person' ? ' in person' : ''}. Members see verified badges on your profile.`
            : pending
              ? v.data?.method === 'in_person'
                ? `Requested ${v.data ? relative(v.data.submitted_at) : ''}. A Kita reviewer will contact you through your notifications to arrange a short in-person check of an original government ID at a Kita office or community event. Your date of birth is locked meanwhile.`
                : `Submitted ${v.data ? relative(v.data.submitted_at) : ''}. Your date of birth is locked while the review is in progress.`
              : 'Verification is required before your profile can take part in introductions. Until then your age is shown as self-declared. A confirmed email address does not prove identity or age.'}
          {profile.identity_status === 'rejected' && v.data?.note ? ` Reviewer note: ${v.data.note}` : ''}
        </p>
        {pending && (
          <Button size="sm" variant="ghost" className="mt-4 border border-gunmetal" loading={busy} onClick={() => run(matrimonyService.cancelVerification, 'Request withdrawn')}>
            Withdraw request
          </Button>
        )}
      </Card>
      <VerificationRecords p={profile} />
      {!verified && !pending && (
        <>
          {!docs.data&&<Card className="p-5">
            <p className="text-sm font-medium">Verify in person</p>
            <PrivacyNote>
              An authorised Kita reviewer checks an original government ID (NIC, passport or driving licence) with you in person. Nothing is uploaded, no copies are kept and no identity numbers are recorded — only that your identity and adult age were confirmed, by whom and when.
            </PrivacyNote>
            <Check checked={consent} onChange={setConsent}>
              I consent to an authorised Kita reviewer checking my government ID in person to confirm my identity and that I am 18 or over.
            </Check>
            <Button className="mt-4" disabled={!consent} loading={busy} onClick={() => run(matrimonyService.requestInPerson, 'In-person verification requested')}>
              Request in-person verification
            </Button>
          </Card>}
          {docs.data ? (
            <Card className="flex flex-col gap-4 p-5">
              <p className="text-sm font-medium">Upload your government ID</p>
              <PrivacyNote>Your ID is stored privately. Authorised reviewers can open it only during review. After a decision or withdrawal, deletion is queued and verified by the server. The outcome and document type are retained. Do not upload unnecessary documents.</PrivacyNote>
              <Select label="Document type" value={type} onChange={v=>{setType(v);setFile(null);setBack(null);setConsent(false);if(input.current)input.current.value='';if(backInput.current)backInput.current.value=''}} options={Object.keys(DOCUMENT_TYPES)} labels={DOCUMENT_TYPES} placeholder="Choose a document" />
              <button type="button" onClick={() => input.current?.click()} className="flex items-center gap-3 rounded-2xl border border-dashed border-gunmetal px-4 py-4 text-left text-sm text-silver transition-colors hover:border-gold/40 hover:text-pearl">
                <FileUp className="size-5 text-gold" strokeWidth={1.5} />
                {file ? file.name : twoSided?'Choose front of ID':'Choose passport photo/details page'}
              </button>
              <input ref={input} type="file" accept={twoSided?"image/jpeg,image/png,image/webp":"image/jpeg,image/png,image/webp,application/pdf"} className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              {twoSided&&<><button type="button" onClick={()=>backInput.current?.click()} className="flex min-h-14 items-center gap-3 rounded-2xl border border-dashed border-gunmetal px-4 py-4 text-left text-sm text-silver"><FileUp className="size-5 text-gold"/>{back?back.name:"Choose back of ID"}</button><input ref={backInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e=>setBack(e.target.files?.[0]??null)}/><p className="text-xs text-silver">Both sides must be clear, uncropped and readable. They are combined on your device into one private review document, not saved to your gallery.</p></>}
              <Check checked={consent} onChange={setConsent}>I consent to a reviewer checking this ID to confirm my identity and adult age. I understand the document will be queued for deletion after review or withdrawal.</Check>
              <Button block loading={busy} disabled={!type || !file || (twoSided&&!back) || !consent} onClick={() => run(async () => { const document=twoSided?await combineIdSides(file!,back!):file!; return matrimonyService.requestVerification(profile.public_id,type,document) }, 'Submitted for review by a Kita reviewer')}>
                Submit document
              </Button>
            </Card>
          ) : (
            <p className="px-1 text-[0.7rem] leading-relaxed text-silver">Remote ID upload (front and back for NIC or driving licence) is not available until secure automatic deletion is verified. For now, request an in-person check. Do not send ID photos through messages.</p>
          )}
        </>
      )}
    </div>
  )
}

export function VerificationPage() {
  return (
    <GuestGate title="Matrimony" body="Sign in to verify your identity.">
      <Inner />
    </GuestGate>
  )
}
function Inner() {
  const { profile, loading, error, reload } = useMyMatrimony()
  return (
    <>
      <PageHeader title="Identity verification" />
      <Page className="py-8 pb-16">
        {loading && <Skeleton className="h-64 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {!loading && !error && !profile && <NeedsProfile />}
        {profile && <VerificationPanel profile={profile} onChanged={reload} />}
      </Page>
    </>
  )
}
