import { useState } from 'react'
import { useNavigate } from 'react-router'
import { ArrowRight } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { Logo } from '@/components/brand/Logo'
import { Songket } from '@/components/brand/Songket'
import { Button } from '@/components/ui/Button'
import { asset, cn } from '@/lib/asset'

const SLIDES = [
  { image: 'images/family.jpg', eyebrow: 'Kita', title: 'One community,\nmany generations.', body: 'A private home for Sri Lankan Malays — wherever life has taken us.' },
  { image: 'images/songket.jpg', eyebrow: 'Warisan', title: 'Heritage,\nwoven forward.', body: 'Trace your lineage, preserve family stories and keep our language alive.' },
  { image: 'images/mosque.jpg', eyebrow: 'Bersatu', title: 'Present for\nevery moment.', body: 'Janazah notices, events, trusted businesses and dignified matrimony.' },
]

export function Onboarding() {
  const [i, setI] = useState(0)
  const nav = useNavigate()
  const { completeOnboarding } = useApp()
  const last = i === SLIDES.length - 1

  const finish = (to: string) => {
    completeOnboarding()
    nav(to, { replace: true })
  }

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[#080808] text-[#F5F5F5] lg:flex-row">
      {/* Imagery */}
      <div className="absolute inset-0 lg:relative lg:w-1/2">
        {SLIDES.map((s, idx) => (
          <img
            key={s.image}
            src={asset(s.image)}
            alt=""
            className={cn(
              'absolute inset-0 h-full w-full object-cover transition-all duration-[1400ms] ease-lux',
              idx === i ? 'scale-100 opacity-100' : 'scale-105 opacity-0',
            )}
          />
        ))}
        <div className="absolute inset-0 bg-gradient-to-b from-[#080808]/70 via-[#080808]/30 to-[#080808] lg:bg-gradient-to-r lg:from-transparent lg:via-transparent lg:to-[#080808]" />
      </div>

      <div className="relative flex flex-1 flex-col px-7 pb-safe pt-safe lg:justify-center lg:px-20">
        <Songket opacity={0.04} className="hidden lg:block" />
        <div className="flex items-center justify-between pt-5 lg:absolute lg:left-20 lg:right-20 lg:top-10">
          <div className="flex items-center gap-3">
            <Logo size={34} />
            <span className="font-brand text-sm tracking-[0.24em]">KITA MELAYU</span>
          </div>
          <button onClick={() => finish('/auth/login')} className="text-xs uppercase tracking-[0.2em] text-[#969696] hover:text-[#F5F5F5]">
            Skip
          </button>
        </div>

        <div className="mt-auto pb-8 lg:mt-0 lg:max-w-md">
          <div key={i} className="animate-fade-up">
            <p className="mb-4 font-brand text-xs tracking-[0.4em] text-[#C9AA73]">{SLIDES[i].eyebrow.toUpperCase()}</p>
            <h1 className="whitespace-pre-line font-brand text-[2.15rem] leading-[1.15] tracking-wide lg:text-5xl">{SLIDES[i].title}</h1>
            <p className="mt-5 max-w-sm text-[0.95rem] leading-relaxed text-[#B4B4B4]">{SLIDES[i].body}</p>
          </div>

          <div className="mt-10 flex items-center gap-2" role="tablist" aria-label="Onboarding progress">
            {SLIDES.map((_, idx) => (
              <button
                key={idx}
                role="tab"
                aria-selected={idx === i}
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setI(idx)}
                className={cn('h-[3px] rounded-full transition-all duration-500 ease-lux', idx === i ? 'w-10 bg-[#C9AA73]' : 'w-4 bg-[#3a3a3a]')}
              />
            ))}
          </div>

          <div className="mt-10 flex flex-col gap-3">
            {last ? (
              <>
                <Button block size="lg" onClick={() => finish('/auth/register')}>
                  Become a member
                </Button>
                <Button block size="lg" variant="outline" className="!text-[#C9AA73]" onClick={() => finish('/auth/login')}>
                  I already have an account
                </Button>
              </>
            ) : (
              <Button block size="lg" onClick={() => setI(i + 1)} icon={<ArrowRight className="size-4" />} className="flex-row-reverse">
                Continue
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
