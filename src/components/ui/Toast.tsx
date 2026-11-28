import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'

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
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-28 z-[60] flex justify-center px-6 lg:bottom-10">
        {msg && (
          <div key={msg.id} className="flex animate-fade-up items-center gap-2.5 rounded-pill border hairline-gold bg-glass px-5 py-3 text-sm text-pearl shadow-lux backdrop-blur-xl">
            <Check className="size-4 text-gold" />
            {msg.text}
          </div>
        )}
      </div>
    </Ctx.Provider>
  )
}

export const useToast = () => useContext(Ctx)
