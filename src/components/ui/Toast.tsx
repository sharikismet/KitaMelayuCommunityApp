import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { Info } from 'lucide-react'

const Ctx = createContext<(msg: string) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<{ id: number; text: string } | null>(null)
  const show = useCallback((text: string) => {
    const id = Date.now()
    setMsg({ id, text })
    setTimeout(() => setMsg((m) => (m?.id === id ? null : m)), 2600)
  }, [])
  return (
    <Ctx.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-[100] flex justify-center px-4 lg:bottom-10">
        {msg && (
          <div key={msg.id} className="flex w-fit max-w-md animate-fade-up items-start gap-2.5 rounded-2xl border hairline-gold bg-carbon px-4 py-3 text-sm leading-relaxed text-pearl shadow-lux">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-gold" />
            <span className="min-w-0 break-words">{msg.text}</span>
          </div>
        )}
      </div>
    </Ctx.Provider>
  )
}

export const useToast = () => useContext(Ctx)
