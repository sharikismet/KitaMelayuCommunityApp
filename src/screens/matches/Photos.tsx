import { nativePlugins, takeNativePhoto } from '@/lib/nativeDevice'
import { useRef, useState } from 'react'
import { myMediaAllowances } from '@/services/storageAllowances'
import { ImagePlus, Trash2 } from 'lucide-react'
import { matrimonyService } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { NeedsProfile } from './Gate'
import { PrivacyNote, usePhotoUrls } from './shared'

/** Owner-only management of private matrimonial photographs. */
export function PhotoManager({ publicId, suspended }: { publicId: string; suspended?: boolean }) {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const { data, loading, error, reload } = useAsync(() => matrimonyService.myPhotos(), [])
  const allowance=useAsync(myMediaAllowances,[publicId])
  const available=allowance.loading||allowance.error?undefined:allowance.data?.find(x=>x.key==='matrimony-photos')?.remaining
  const slots=Math.max(0,Math.min(6-(data?.length??0),available??6))
  const urls = usePhotoUrls((data ?? []).map((p) => p.path))

  const add = async (files: FileList | File[] | null) => {
    if (!files?.length || busy) return
    if(!slots){toast('Your photo storage limit has been reached. Remove an unused photograph or contact support.');if(input.current)input.current.value='';return}
    setBusy(true)
    try {
      for (const f of Array.from(files).slice(0, slots)) await matrimonyService.addPhoto(publicId, f)
      toast(files.length>slots?'Available photo slots filled':'Photograph added privately')
      reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      allowance.reload()
      reload()
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  const remove = async (id: string) => {
    try {
      await matrimonyService.removePhoto(id)
      toast('Photograph removed')
      reload()
      allowance.reload()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PrivacyNote>
        Your photographs are stored privately and are hidden from every member by default. You choose, introduction by introduction, whether to share them after you have both accepted. Access is checked on every view and links expire within a minute. Once someone has seen a photograph it could be captured — Kita Melayu cannot remotely erase copies.
      </PrivacyNote>
      {loading && <Skeleton className="h-40 rounded-card" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {data.map((p) => (
            <div key={p.id} className="group relative aspect-[4/5] overflow-hidden rounded-2xl border border-gunmetal bg-graphite">
              {urls[p.path] ? <img src={urls[p.path]} alt="Your private photograph" className="size-full object-cover" referrerPolicy="no-referrer" /> : <Skeleton className="size-full rounded-none" />}
              <button onClick={() => remove(p.id)} aria-label="Remove photograph" className="absolute right-2 top-2 grid size-9 place-items-center rounded-full bg-black/60 text-[#EDEDED] backdrop-blur hover:bg-black/80">
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
          {slots > 0 && !suspended && (
            <button onClick={() => input.current?.click()} disabled={busy} className="flex aspect-[4/5] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-gunmetal text-silver transition-colors hover:border-gold/40 hover:text-gold">
              <ImagePlus className="size-6" strokeWidth={1.4} />
              <span className="text-xs">{busy ? 'Uploading…' : 'Choose from gallery'}</span>
            </button>
          )}
        </div>
      )}
      {slots>0&&!suspended&&nativePlugins()?.Camera&&<Button type="button" variant="outline" disabled={busy} onClick={async()=>{try{const f=await takeNativePhoto();if(f)await add([f])}catch{toast('Camera unavailable or cancelled. Choose a photo instead.')}}}>Take photo</Button>}
      <p className="text-[0.7rem] text-silver">JPEG, PNG or WebP, up to 5 MB each, at most six. Photographs are optional.</p>
      {available!==undefined&&available!==null&&<p role="status" className="text-xs text-silver">{slots} upload slots remaining. Stored files awaiting removal also count toward your allowance.</p>}
      {allowance.error&&<p className="text-xs text-silver">Storage allowance unavailable. The server still checks all upload limits.</p>}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => void add(e.target.files)} />
    </div>
  )
}

export function PhotosPage() {
  return (
    <GuestGate title="Matrimony" body="Sign in to manage your photographs.">
      <Inner />
    </GuestGate>
  )
}
function Inner() {
  const { profile, loading, error, reload } = useMyMatrimony()
  return (
    <>
      <PageHeader title="Private photographs" />
      <Page className="py-8 pb-16">
        {loading && <Skeleton className="h-64 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {!loading && !error && !profile && <NeedsProfile />}
        {profile && <PhotoManager publicId={profile.public_id} suspended={!!profile.suspended_at} />}
        {profile && (
          <p className="mt-8 text-xs text-silver">
            Share photographs with a specific person from <span className="text-pearl">Introductions</span> once you have both accepted.
          </p>
        )}
        {profile && (
          <div className="mt-4">
            <Button variant="outline" size="sm" onClick={() => history.back()}>
              Done
            </Button>
          </div>
        )}
      </Page>
    </>
  )
}
