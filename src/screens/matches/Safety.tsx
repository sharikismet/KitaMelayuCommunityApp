import type { ReactNode } from 'react'
import { Ban, Flag, Lock, MessageCircleWarning, ShieldCheck, UserX } from 'lucide-react'
import { matrimonyService } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { relative } from '@/lib/colombo'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'

const GUIDANCE: [ReactNode, string, string][] = [
  [<Lock key="1" className="size-4" />, 'Protect your personal information', 'Keep phone numbers, home address, workplace and financial details private until you trust someone. Kita never asks for passwords or payments in a conversation.'],
  [<ShieldCheck key="2" className="size-4" />, 'Involve family and meet safely', 'Consider involving a family representative. When meeting, choose a public place, tell someone you trust and arrange your own transport.'],
  [<MessageCircleWarning key="3" className="size-4" />, 'Watch for warning signs', 'Requests for money, pressure to move off the platform quickly, refusing to share basic details, or stories that change are reasons to pause.'],
  [<UserX key="4" className="size-4" />, 'Impersonation', 'If a profile uses someone else’s photographs or identity, report it as suspected impersonation. Moderators review every report.'],
  [<Flag key="5" className="size-4" />, 'Report and block', 'Use Report or Block on any profile or message. Moderators see only the report and the specific message you report — not your whole conversation.'],
]

export function MatrimonySafety() {
  return (
    <GuestGate title="Kita Matrimony safety" body="Sign in to manage safety settings.">
      <Inner />
    </GuestGate>
  )
}

function Inner() {
  const { profile } = useMyMatrimony()
  return (
    <>
      <PageHeader title="Safety & reporting" />
      <Page className="flex flex-col gap-8 py-8 pb-16">
        <div className="grid gap-3 sm:grid-cols-2">
          {GUIDANCE.map(([icon, t, b]) => (
            <Card key={t} className="p-5">
              <p className="flex items-center gap-2 text-sm font-medium text-pearl">
                <span className="text-gold">{icon}</span> {t}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-silver">{b}</p>
            </Card>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-silver">If you are in immediate danger, contact local emergency services. Matrimonial moderation affects only Kita Matrimony — never your community account, organisations or events.</p>
        {profile && <Blocked />}
      </Page>
    </>
  )
}

function Blocked() {
  const toast = useToast()
  const { data, loading, error, reload } = useAsync(() => matrimonyService.blocked(), [])
  return (
    <section>
      <h2 className="mb-3 px-1 text-[0.66rem] font-semibold uppercase tracking-[0.22em] text-silver">Blocked members</h2>
      {loading && <Skeleton className="h-20 rounded-card" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && !data.length && <p className="px-1 text-sm text-silver">You have not blocked anyone.</p>}
      {data && data.length > 0 && (
        <Card className="divide-y divide-gunmetal">
          {data.map((b) => (
            <div key={b.public_id} className="flex items-center gap-3 px-4 py-3">
              <Ban className="size-4 text-silver" />
              <p className="flex-1 text-sm">
                {b.first_name} <span className="text-xs text-silver">· {relative(b.blocked_at)}</span>
              </p>
              <Button
                size="sm"
                variant="ghost"
                className="border border-gunmetal"
                onClick={async () => {
                  try {
                    await matrimonyService.unblock(b.public_id)
                    toast(`${b.first_name} unblocked. Previous introductions are not restored.`)
                    reload()
                  } catch (e) {
                    toast((e as Error).message)
                  }
                }}
              >
                Unblock
              </Button>
            </div>
          ))}
        </Card>
      )}
    </section>
  )
}
