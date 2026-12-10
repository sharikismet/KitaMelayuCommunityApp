import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { createPortal } from 'react-dom'

const opened: HTMLElement[] = []
let previousOverflow = ''
export function dismissTopSheet():boolean{
 const panel=opened[opened.length-1]
 if(!panel)return false
 panel.querySelector<HTMLButtonElement>('[data-sheet-close]')?.click()
 return true
}
const focusableSelector = 'a[href],button,input,select,textarea,[tabindex],[contenteditable="true"]'
function tabStops(panel: HTMLElement) {
  return Array.from(panel.querySelectorAll<HTMLElement>(focusableSelector)).filter(el =>
    el.tabIndex >= 0 && !el.matches(':disabled,input[type="hidden"]') &&
    !el.closest('[hidden],[inert],[aria-hidden="true"]') &&
    getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')
}
function focusPanel(panel: HTMLElement) {
  const close=panel.querySelector<HTMLElement>('[data-sheet-close]')
  ;(close ?? tabStops(panel)[0] ?? panel).focus({preventScroll:true})
}

/** Native-style bottom sheet (centered dialog on desktop). Only the top sheet handles focus/Escape. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => {
    const panel = panelRef.current
    if (!open || !panel) return
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!opened.length) {
      previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    opened.push(panel)
    const isTop = () => opened[opened.length-1] === panel
    focusPanel(panel)
    const onKey = (e: KeyboardEvent) => {
      if (!isTop() || e.defaultPrevented) return
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
      } else if (e.key === 'Tab') {
        const items = tabStops(panel)
        const first = items[0], last = items[items.length-1]
        const current = document.activeElement
        if (!first || !last) { e.preventDefault(); panel.focus(); return }
        if (!items.includes(current as HTMLElement) || (e.shiftKey ? current === first : current === last)) {
          e.preventDefault()
          ;(e.shiftKey ? last : first).focus()
        }
      }
    }
    const onFocus = (e: FocusEvent) => {
      if (isTop() && e.target instanceof Node && !panel.contains(e.target)) focusPanel(panel)
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('focusin', onFocus)
    return () => {
      const wasTop = isTop()
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('focusin', onFocus)
      const index = opened.indexOf(panel)
      if (index !== -1) opened.splice(index, 1)
      if (!opened.length) document.body.style.overflow = previousOverflow
      if (wasTop) {
        const next = opened[opened.length-1]
        if (before?.isConnected && (!next || next.contains(before))) before.focus({preventScroll:true})
        else if (next) focusPanel(next)
      }
    }
  }, [open])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center lg:items-center" >
      <button aria-hidden="true" tabIndex={-1} type="button" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" />
      <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title || 'Dialog'} className="relative max-h-[90dvh] w-full min-w-0 max-w-lg overflow-y-auto overscroll-contain rounded-t-sheet border-t hairline-gold bg-graphite text-pearl pb-safe shadow-lux lg:max-h-[85dvh] lg:rounded-sheet lg:border">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-gunmetal/60 bg-graphite px-4 pb-2 pt-4 sm:px-6">
          <span className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-gunmetal lg:hidden" />
          <h3 className="mt-2 min-w-0 break-words text-base leading-snug font-semibold">{title}</h3>
          <button data-sheet-close type="button" onClick={onClose} aria-label="Close dialog" className="mt-2 grid size-11 shrink-0 place-items-center rounded-full text-silver hover:bg-pearl/5 hover:text-pearl">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-w-0 px-4 pb-6 pt-4 sm:px-6">{children}</div>
      </div>
    </div>,document.body
  )
}
