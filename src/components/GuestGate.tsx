import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Lock } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Button } from '@/components/ui/Button'
import { Songket } from '@/components/brand/Songket'

/** Wraps member-only screens. Real enforcement lives in RLS on the server. */
export function GuestGate({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  const { session, signOut } = useApp()
  if (session?.kind !== 'guest') return <>{children}</>
  return (
    <div className="relative flex min-h-[80dvh] flex-col items-center justify-center overflow-hidden px-8 pt-safe text-center">
      <Songket opacity={0.05} className="[mask-image:radial-gradient(circle,black,transparent_65%)]" />
      <div className="relative grid size-16 place-items-center rounded-full border hairline-gold text-gold">
        <Lock className="size-6" strokeWidth={1.3} />
      </div>
      <h1 className="relative mt-7 font-brand text-2xl tracking-wide">{title}</h1>
      <p className="relative mt-3 max-w-xs text-sm leading-relaxed text-silver">{body}</p>
      <Link to="/auth/register" onClick={() => void signOut()} className="relative mt-8">
        <Button size="lg">Become a member</Button>
      </Link>
    </div>
  )
}
