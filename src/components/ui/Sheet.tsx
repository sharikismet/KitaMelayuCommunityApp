import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'

/** Native-style bottom sheet (centered dialog on desktop). */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center lg:items-center" role="dialog" aria-modal aria-label={title}>
      <button aria-label="Close" onClick={onClose} className="absolute inset-0 animate-fade bg-black/70 backdrop-blur-sm" />
      <div className="relative max-h-[88dvh] w-full max-w-lg animate-sheet overflow-y-auto rounded-t-sheet border-t hairline-gold bg-graphite pb-safe lg:animate-fade-up lg:rounded-sheet lg:border">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-graphite/95 px-6 pb-3 pt-4 backdrop-blur">
          <span className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-gunmetal lg:hidden" />
          <h3 className="mt-2 text-base font-semibold">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="mt-2 grid size-9 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-pearl">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-6 pb-8">{children}</div>
      </div>
    </div>
  )
}
