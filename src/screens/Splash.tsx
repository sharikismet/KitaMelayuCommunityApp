import { useEffect, useState } from 'react'
import { Logo } from '@/components/brand/Logo'
import { Songket } from '@/components/brand/Songket'
import { cn } from '@/lib/asset'

export function Splash({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    const a = setTimeout(() => setLeaving(true), 2500)
    const b = setTimeout(onDone, 3100)
    return () => {
      clearTimeout(a)
      clearTimeout(b)
    }
  }, [onDone])

  return (
    <div
      className={cn(
        'fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#080808] transition-opacity duration-700',
        leaving && 'pointer-events-none opacity-0',
      )}
      style={{ ['--km-gold' as string]: '#C9AA73', ['--km-platinum' as string]: '#E3C99A' }}
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(201_170_115/0.10),transparent_60%)]" />
      <Songket opacity={0.035} scale={1.4} className="[mask-image:radial-gradient(circle,black,transparent_70%)]" />
      <div className="logo-glow relative">
        <Logo size={112} animated />
      </div>
      <h1 className="mt-10 animate-fade-up font-brand text-[1.7rem] tracking-[0.3em] text-[#F5F5F5] [animation-delay:900ms]">KITA MELAYU</h1>
      <div className="mt-4 h-px w-16 animate-fade bg-gradient-to-r from-transparent via-[#C9AA73] to-transparent [animation-delay:1200ms]" />
      <p className="mt-4 animate-fade-up text-[0.68rem] uppercase tracking-[0.34em] text-[#969696] [animation-delay:1300ms]">Uniting all Sri Lankan Malays</p>
    </div>
  )
}
