import { combineIdSides } from '@/lib/idDocument'
import { useState } from 'react'
import {PhotoSourcePicker} from '@/components/ui/PhotoSourcePicker'
import { BadgeCheck, Clock, ShieldCheck } from 'lucide-react'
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
 * reviewer's recorded decision sets "verified". Online documents are the preferred workflow; legacy in-person requests remain reviewable.
 */
export function VerificationPanel({ profile, onChanged }: { profile: MyMatrimonyProfile; onChanged: () => void }) {
  const toast = useToast()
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
            ? `Your identity and age (18+) have been verified${profile.identity_method === 'in_person' ? ' in person' : ''}. Members see verified badges on your profile.`
            : pending
              ? v.data?.method === 'in_person'
                ? `Requested ${v.data ? relative(v.data.submitted_at) : ''}. A Kita reviewer will contact you through your notifications to arrange a short in-person check of an original government ID at a Kita office or community event. Your date of birth is locked meanwhile.`
                : `Submitted ${v.data ? relative(v.data.submitted_at) : ''}. Your date of birth is locked while the review is in progress.`
              : 'Verify your identity and age to start introductions.'}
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
          {docs.data ? (
            <Card className="flex flex-col gap-4 p-5">
              <p className="text-sm font-medium">Upload your government ID</p>
              <PrivacyNote>Your ID is private and available only to reviewers during verification. It is queued for deletion after review or withdrawal; the result and document type are retained.</PrivacyNote>
              <Select label="Document type" value={type} onChange={v=>{setType(v);setFile(null);setBack(null);setConsent(false)}} options={Object.keys(DOCUMENT_TYPES)} labels={DOCUMENT_TYPES} placeholder="Choose a document" />
              <PhotoSourcePicker key={type+'-front'} label={twoSided?'Upload front of ID':'Upload passport details page'} value={file} onChange={setFile} disabled={busy} idDocument accept={twoSided?'image/jpeg,image/png,image/webp':'image/jpeg,image/png,image/webp,application/pdf'}/>
              {twoSided&&<><PhotoSourcePicker key={type+'-back'} label="Upload back of ID" value={back} onChange={setBack} disabled={busy} idDocument/><p className="text-xs text-silver">Make sure both sides are clear and readable.</p></>}
              <Check checked={consent} onChange={setConsent}>I consent to a reviewer checking this ID to confirm my identity and adult age. I understand the document will be queued for deletion after review or withdrawal.</Check>
              <Button block loading={busy} disabled={!type || !file || (twoSided&&!back) || !consent} onClick={() => run(async () => { const document=twoSided?await combineIdSides(file!,back!):file!; return matrimonyService.requestVerification(profile.public_id,type,document) }, 'Submitted for review')}>
                Submit document
              </Button>
            </Card>
          ) : (
            <Card className="p-5"><p className="text-sm font-medium">Online ID verification</p><p className="mt-2 text-xs text-silver">{docs.loading?'Checking secure upload availability…':'Online ID uploads are temporarily unavailable. You can complete and submit the rest of your application, then return here once document handling is enabled. Do not send ID photos through messages.'}</p><Button type="button" variant="outline" size="sm" className="mt-3" onClick={docs.reload}>Check availability again</Button></Card>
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
