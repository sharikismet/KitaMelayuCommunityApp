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
import { Select } from '@/components/ui/FormBits'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { NeedsProfile } from './Gate'
import { PrivacyNote } from './shared'

/** Moderator-reviewed identity verification. Never simulated: only a moderator decision sets “verified”. */
export function VerificationPanel({ profile, onChanged }: { profile: MyMatrimonyProfile; onChanged: () => void }) {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [type, setType] = useState('nic')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const v = useAsync(() => matrimonyService.myVerification(), [profile.identity_status])

  const submit = async () => {
    if (!file) return toast('Choose a photo or scan of your document')
    setBusy(true)
    try {
      await matrimonyService.requestVerification(profile.public_id, type, file)
      toast('Submitted for review by a Kita moderator')
      setFile(null)
      onChanged()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const cancel = async () => {
    setBusy(true)
    try {
      await matrimonyService.cancelVerification()
      toast('Request withdrawn and document deleted')
      onChanged()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Card gold={profile.identity_status === 'verified'} className="p-5">
        <p className="flex items-center gap-2 text-sm font-medium">
          {profile.identity_status === 'verified' ? <BadgeCheck className="size-4 text-gold" /> : profile.identity_status === 'pending' ? <Clock className="size-4 text-gold" /> : <ShieldCheck className="size-4 text-silver" />}
          {profile.identity_status === 'verified' ? 'Identity verified' : profile.identity_status === 'pending' ? 'Awaiting moderator review' : profile.identity_status === 'rejected' ? 'Verification not approved' : 'Identity not verified'}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-silver">
          {profile.identity_status === 'verified'
            ? 'A Kita moderator compared your document with your profile name and date of birth. Members see an “Identity verified” badge and your age is shown as verified.'
            : profile.identity_status === 'pending'
              ? `Submitted ${v.data ? relative(v.data.submitted_at) : ''}. Your date of birth is locked while the review is in progress.`
              : 'Without verification your age is shown as self-declared. A confirmed email address does not prove identity or age.'}
          {profile.identity_status === 'rejected' && v.data?.note ? ` Moderator note: ${v.data.note}` : ''}
        </p>
        {profile.identity_status === 'pending' && (
          <Button size="sm" variant="ghost" className="mt-4 border border-gunmetal" loading={busy} onClick={cancel}>
            Withdraw request
          </Button>
        )}
      </Card>
      {(profile.identity_status === 'unverified' || profile.identity_status === 'rejected') && (
        <>
          <PrivacyNote>
            Upload one clear image of a government ID. Only platform moderators can open it, and only while it is being reviewed. The file is deleted as soon as a decision is made — we keep only the outcome and the document type. Please do not upload any other documents.
          </PrivacyNote>
          <Select label="Document type" value={type} onChange={setType} options={Object.keys(DOCUMENT_TYPES)} labels={DOCUMENT_TYPES} placeholder="Choose a document" />
          <button type="button" onClick={() => input.current?.click()} className="flex items-center gap-3 rounded-2xl border border-dashed border-gunmetal px-4 py-4 text-left text-sm text-silver transition-colors hover:border-gold/40 hover:text-pearl">
            <FileUp className="size-5 text-gold" strokeWidth={1.5} />
            {file ? file.name : 'Choose an image or PDF (up to 8 MB)'}
          </button>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <Button block loading={busy} disabled={!file} onClick={submit}>
            Submit for verification
          </Button>
        </>
      )}
    </div>
  )
}

export function VerificationPage() {
  return (
    <GuestGate title="Kita Matrimony" body="Sign in to verify your identity.">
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
