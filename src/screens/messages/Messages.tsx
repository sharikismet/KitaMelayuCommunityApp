import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ChevronLeft, Lock, MessageCircle, MoreHorizontal, SendHorizontal, ShieldCheck } from 'lucide-react'
import { api } from '@/services/api'
import { useAsync } from '@/hooks/useAsync'
import { conversations } from '@/data/demo'
import { GuestGate } from '@/components/GuestGate'
import { Page } from '@/components/layout/PageHeader'
import { Avatar, Card, DemoBadge, EmptyState, ErrorState, Eyebrow, Skeleton } from '@/components/ui/primitives'
import { cn } from '@/lib/asset'

export function Messages() {
  return (
    <GuestGate title="Private messages" body="Sign in to message associations, businesses and accepted matrimony introductions.">
      <Inbox />
    </GuestGate>
  )
}

function Inbox() {
  const { data, loading, error, reload } = useAsync(api.messages.conversations)
  return (
    <div className="pt-safe">
      <Page className="pt-8 lg:pt-12">
        <div className="flex items-start justify-between">
          <div>
            <Eyebrow>Inbox</Eyebrow>
            <h1 className="mt-2 text-[1.85rem] font-semibold">Messages</h1>
          </div>
          <DemoBadge className="mt-1" />
        </div>
        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-gunmetal px-4 py-3.5">
          <Lock className="mt-0.5 size-4 shrink-0 text-gold" strokeWidth={1.6} />
          <p className="text-xs leading-relaxed text-silver">Matrimony conversations open only after both members accept an introduction.</p>
        </div>
        <Card className="mt-6 mb-10 divide-y divide-gunmetal">
          {loading &&
            [0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-4 p-4">
                <Skeleton className="size-12 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-1/3" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </div>
            ))}
          {error && <ErrorState onRetry={reload} />}
          {data?.length === 0 && <EmptyState icon={<MessageCircle className="size-5" strokeWidth={1.5} />} title="No conversations yet" />}
          {data?.map((c) => (
            <Link key={c.id} to={`/messages/${c.id}`} className="flex items-center gap-4 p-4 transition-colors hover:bg-pearl/[0.02]">
              <Avatar initials={c.initials} size={50} gold={c.kind === 'matrimony'} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate text-[0.95rem] font-medium">{c.name}</p>
                  <span className={cn('shrink-0 text-[0.7rem]', c.unread ? 'text-gold' : 'text-silver')}>{c.time}</span>
                </div>
                <div className="mt-0.5 flex items-center gap-3">
                  <p className={cn('flex-1 truncate text-[0.82rem]', c.unread ? 'text-pearl/90' : 'text-silver')}>{c.preview}</p>
                  {c.unread > 0 && <span className="grid size-5 place-items-center rounded-full bg-gold text-[0.62rem] font-semibold text-on-gold">{c.unread}</span>}
                </div>
                {c.kind === 'matrimony' && <p className="mt-1 text-[0.62rem] uppercase tracking-[0.18em] text-gold">Matrimony · mutual</p>}
              </div>
            </Link>
          ))}
        </Card>
      </Page>
    </div>
  )
}

export function Thread() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const convo = conversations.find((c) => c.id === id)
  const { data, loading, setData } = useAsync(() => api.messages.thread(id), [id])
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => end.current?.scrollIntoView({ behavior: 'smooth' }), [data])

  const send = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    setData((d) => [...(d ?? []), { id: String(Date.now()), from: 'me', text: text.trim(), time: now }])
    setText('')
  }

  if (!convo) return <EmptyState title="Conversation not found" />

  return (
    <div className="flex h-dvh flex-col">
      <header className="border-b border-gunmetal/60 bg-glass pt-safe backdrop-blur-2xl">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-3 lg:px-8">
          <button onClick={() => nav('/messages')} aria-label="Back" className="grid size-10 place-items-center rounded-full hover:bg-pearl/5">
            <ChevronLeft className="size-5" />
          </button>
          <Avatar initials={convo.initials} size={38} gold={convo.kind === 'matrimony'} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[0.95rem] font-medium">{convo.name}</p>
            <p className="text-[0.68rem] text-silver">{convo.kind === 'matrimony' ? 'Mutual introduction' : 'Community'}</p>
          </div>
          <button aria-label="Options" className="grid size-10 place-items-center rounded-full text-silver hover:bg-pearl/5">
            <MoreHorizontal className="size-5" />
          </button>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-3 px-5 py-6 lg:px-8">
          {convo.kind === 'matrimony' && (
            <p className="mx-auto mb-3 flex items-center gap-2 rounded-pill border border-gunmetal px-4 py-2 text-[0.68rem] text-silver">
              <ShieldCheck className="size-3.5 text-gold" /> You both accepted this introduction
            </p>
          )}
          {loading && <Skeleton className="h-12 w-2/3 rounded-2xl" />}
          {data?.map((m) => (
            <div key={m.id} className={cn('flex animate-fade-up', m.from === 'me' ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[78%] rounded-3xl px-4 py-3 text-[0.9rem] leading-relaxed',
                  m.from === 'me' ? 'rounded-br-md bg-gradient-to-b from-platinum to-gold text-on-gold' : 'rounded-bl-md border border-gunmetal bg-carbon text-pearl',
                )}
              >
                {m.text}
                <span className={cn('mt-1 block text-right text-[0.62rem]', m.from === 'me' ? 'text-on-gold/60' : 'text-silver')}>{m.time}</span>
              </div>
            </div>
          ))}
          <div ref={end} />
        </div>
      </div>
      <form onSubmit={send} className="border-t border-gunmetal/60 bg-glass pb-safe backdrop-blur-2xl">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-3 lg:px-8">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message" aria-label="Message" className="h-12 flex-1 rounded-pill border border-gunmetal bg-graphite px-5 text-[0.92rem] outline-none placeholder:text-silver/70 focus:border-gold/50" />
          <button type="submit" aria-label="Send" disabled={!text.trim()} className="grid size-12 place-items-center rounded-full bg-gold text-on-gold transition-all active:scale-95 disabled:opacity-40">
            <SendHorizontal className="size-4" />
          </button>
        </div>
      </form>
    </div>
  )
}
