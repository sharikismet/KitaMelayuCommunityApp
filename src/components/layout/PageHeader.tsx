import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { ChevronLeft } from 'lucide-react'

/** Sticky translucent header for secondary screens. */
export function PageHeader({ title, back = true, right }: { title: string; back?: boolean; right?: ReactNode }) {
  const nav = useNavigate()
  return (
    <header className="sticky top-0 z-30 border-b border-gunmetal/60 bg-glass pt-safe backdrop-blur-2xl">
      <div className="mx-auto flex min-h-14 max-w-3xl items-center gap-2 px-3 py-1 lg:px-8">
        {back && (
          <button type="button" onClick={() => nav(-1)} aria-label="Back" className="grid size-11 shrink-0 place-items-center rounded-full text-pearl hover:bg-pearl/5 active:scale-95">
            <ChevronLeft className="size-5" />
          </button>
        )}
        <h1 className="min-w-0 flex-1 break-words px-1 py-1 text-[1rem] leading-snug font-semibold">{title}</h1>
        {right}
      </div>
    </header>
  )
}

export function Page({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full min-w-0 max-w-3xl px-5 lg:px-8 ${className}`}>{children}</div>
}
