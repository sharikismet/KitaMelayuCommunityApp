import { CapturePhotoButton } from '@/components/ui/CapturePhotoButton'
import { useRef, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { associationService, type GalleryItem } from '@/services/associations'
import { eventService } from '@/services/events'
import { useAsync } from '@/hooks/useAsync'
import { useMedia } from '@/hooks/useMedia'
import { removeMedia, uploadMedia } from '@/lib/media'
import { Button } from '@/components/ui/Button'
import { Sheet } from '@/components/ui/Sheet'
import { useToast } from '@/components/ui/Toast'

/** Photo gallery shared by events and associations. */
export function Gallery({ kind, ownerId, canEdit, title = 'Gallery' }: { kind: 'event' | 'association'; ownerId: string; canEdit: boolean; title?: string }) {
  const { session } = useApp()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [open, setOpen] = useState<GalleryItem | null>(null)
  const svc = kind === 'event' ? eventService : associationService
  const { data, reload } = useAsync(() => svc.gallery(ownerId), [ownerId, kind])
  const urls = useMedia((data ?? []).map((g) => g.path))

  if (!canEdit && !data?.length) return null

  const upload = async (files: FileList | File[] | null) => {
    if (!files?.length || !session?.user || uploading || !canEdit) return
    setUploading(true)
    try {
      for (const f of Array.from(files).slice(0, 10)) {
        const path = await uploadMedia(kind === 'event' ? `events/${ownerId}` : `associations/${ownerId}/gallery`, f)
        await svc.addGallery(ownerId, session.user.id, path, null)
      }
      toast('Photos added')
      reload()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setUploading(false)
    }
  }
  const remove = async (g: GalleryItem) => {
    try {
      await svc.deleteGallery(g.id)
      await removeMedia([g.path])
      setOpen(null)
      reload()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">{title}</h2>
        {canEdit && (
          <>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => { void upload(e.target.files); e.target.value = '' }} />
            <Button size="sm" variant="ghost" loading={uploading} icon={<ImagePlus className="size-3.5" />} onClick={() => fileRef.current?.click()}>
              Gallery
            </Button>
            <CapturePhotoButton disabled={uploading} onPhoto={f=>upload([f])}/>
          </>
        )}
      </div>
      {data && data.length === 0 ? (
        <p className="rounded-card border border-dashed border-gunmetal px-5 py-8 text-center text-xs text-silver">No photos yet.</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {data?.map((g) => (
            <button key={g.id} onClick={() => setOpen(g)} className="aspect-square overflow-hidden rounded-xl border border-gunmetal bg-graphite">
              {urls[g.path] && <img src={urls[g.path]} alt={g.caption ?? ''} loading="lazy" className="size-full object-cover" />}
            </button>
          ))}
        </div>
      )}
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Photo">
        {open && (
          <div>
            {urls[open.path] && <img src={urls[open.path]} alt={open.caption ?? ''} className="w-full rounded-2xl" />}
            {canEdit && (
              <Button className="mt-4" variant="danger" size="sm" icon={<Trash2 className="size-3.5" />} onClick={() => remove(open)}>
                Delete photo
              </Button>
            )}
          </div>
        )}
      </Sheet>
    </section>
  )
}
