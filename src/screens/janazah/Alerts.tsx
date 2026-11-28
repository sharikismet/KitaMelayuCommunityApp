import { useEffect, useState } from 'react'
import { BellRing } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { janazahService } from '@/services/janazah'
import { DISTRICTS } from '@/data/districts'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Card, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'

export function JanazahAlerts() {
  return (
    <GuestGate title="District alerts" body="Sign in to be notified when Janazah announcements are published in your districts.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { session } = useApp()
  const toast = useToast()
  const uid = session?.user?.id ?? ''
  const [on, setOn] = useState<Set<string> | null>(null)
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setError(undefined)
    janazahService
      .alerts(uid)
      .then((d) => setOn(new Set(d)))
      .catch((e: Error) => setError(e.message))
  }, [uid, attempt])

  const toggle = async (district: string, value: boolean) => {
    if (!on) return
    const prev = new Set(on)
    const next = new Set(on)
    value ? next.add(district) : next.delete(district)
    setOn(next)
    try {
      await janazahService.setAlert(uid, district, value)
    } catch (e) {
      setOn(prev)
      toast((e as Error).message)
    }
  }

  return (
    <>
      <PageHeader title="District alerts" />
      <Page className="py-6 pb-14">
        <Card className="flex items-start gap-3 p-4">
          <BellRing className="mt-0.5 size-4 shrink-0 text-gold" strokeWidth={1.6} />
          <p className="text-xs leading-relaxed text-silver">
            You will receive an in-app notification when a verified announcement is published for the districts you choose. Phone push notifications will follow in the Android app.
          </p>
        </Card>
        {error && <ErrorState message={error} onRetry={() => setAttempt((a) => a + 1)} />}
        {!on && !error && <Skeleton className="mt-6 h-96 rounded-card" />}
        {on && (
          <>
            <Card className="mt-6">
              <div className="flex items-center gap-4 px-5 py-4">
                <div className="flex-1">
                  <p className="text-[0.9rem]">All districts</p>
                  <p className="text-xs text-silver">Every announcement across Sri Lanka</p>
                </div>
                <Toggle label="All districts" checked={on.has('ALL')} onChange={(v) => toggle('ALL', v)} />
              </div>
            </Card>
            {on.has('ALL') ? (
              <p className="mt-4 px-1 text-xs text-silver">Turn off “All districts” to choose specific districts.</p>
            ) : (
              <Card className="mt-4 divide-y divide-gunmetal">
                {DISTRICTS.map((d) => (
                  <div key={d} className="flex items-center gap-4 px-5 py-3.5">
                    <p className="flex-1 text-[0.9rem]">{d}</p>
                    <Toggle label={d} checked={on.has(d)} onChange={(v) => toggle(d, v)} />
                  </div>
                ))}
              </Card>
            )}
          </>
        )}
      </Page>
    </>
  )
}
