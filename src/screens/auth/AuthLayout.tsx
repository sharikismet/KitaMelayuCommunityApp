import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronLeft } from 'lucide-react'
import { Logo } from '@/components/brand/Logo'
import { Songket } from '@/components/brand/Songket'
import { asset } from '@/lib/asset'

export function AuthLayout({ title, subtitle, children, back, footer }: { title: string; subtitle?: string; children: ReactNode; back?: string; footer?: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-obsidian">
      <div className="relative hidden w-[46%] overflow-hidden lg:block">
        <img src={asset('images/songket.jpg')} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/30 to-black/80" />
        <div className="absolute bottom-14 left-14 right-14 text-[#F5F5F5]">
          <Logo size={56} />
          <p className="mt-8 font-brand text-3xl leading-snug tracking-wide">Uniting all<br />Sri Lankan Malays</p>
        </div>
      </div>
      <div className="relative flex flex-1 flex-col px-6 pb-safe pt-safe">
        <Songket opacity={0.035} className="[mask-image:linear-gradient(to_bottom,black,transparent_40%)]" />
        <div className="relative flex h-16 items-center">
          {back && (
            <Link to={back} aria-label="Back" className="-ml-2 grid size-10 place-items-center rounded-full text-pearl hover:bg-pearl/5">
              <ChevronLeft className="size-5" />
            </Link>
          )}
        </div>
        <div className="relative mx-auto flex w-full max-w-sm flex-1 flex-col pb-10">
          <div className="mb-10 mt-4 animate-fade-up">
            <Logo size={44} className="lg:hidden" />
            <h1 className="mt-8 text-[1.75rem] font-semibold leading-tight">{title}</h1>
            {subtitle && <p className="mt-3 text-[0.92rem] leading-relaxed text-silver">{subtitle}</p>}
          </div>
          <div className="animate-fade-up [animation-delay:120ms]">{children}</div>
          {footer && <div className="mt-auto pt-10 text-center text-sm text-silver">{footer}</div>}
        </div>
      </div>
    </div>
  )
}
