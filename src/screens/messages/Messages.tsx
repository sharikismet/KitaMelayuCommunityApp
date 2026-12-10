import {useTypingIndicator} from '@/hooks/useTypingIndicator'
import {TypingBubble} from '@/components/ui/TypingBubble'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Ban, ChevronLeft, CloudOff, Flag, MessageCircle, MoreHorizontal, Plus, Search, SendHorizontal, ShieldCheck, UserRound, XCircle } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { MESSAGES_READ_EVENT, useNotifications } from '@/app/Notifications'
import { supabase } from '@/lib/supabase'
import { matrimonyService, type ChatMessage } from '@/services/matrimony'
import { useAsync } from '@/hooks/useAsync'
import { useOnline } from '@/hooks/useOnline'
import { formatTime, relative } from '@/lib/colombo'
import { initials } from '@/data/matrimony'
import { GuestGate } from '@/components/GuestGate'
import { Page } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Avatar, Card, EmptyState, ErrorState, Eyebrow, Skeleton, Toggle } from '@/components/ui/primitives'
import { Sheet } from '@/components/ui/Sheet'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'
import { ConfirmSheet, ReportSheet } from '@/screens/matches/shared'
import { communityService } from '@/services/community'

/** Subscribes to the caller's own message events (no content, no sender identity) via Supabase Realtime. */
function useMessageEvents(onEvent: (conversationId: string) => void) {
  const { session } = useApp()
  const uid = session?.kind === 'user' ? session.user.id : null
  const cb = useRef(onEvent)
  cb.current = onEvent
  useEffect(() => {
    if (!uid) return
    const channel = supabase
      .channel(`message_events:${uid}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_events', filter: `user_id=eq.${uid}` }, (payload) => cb.current(String((payload.new as { conversation_id: string }).conversation_id)))
      .subscribe()
    const onFocus = () => document.visibilityState === 'visible' && cb.current('*')
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [uid])
}

export function Messages() {
  return (
    <GuestGate title="Private messages" body="Sign in to read community and Matrimony conversations.">
      <KeyedInbox />
    </GuestGate>
  )
}

function KeyedInbox() {
  const { session } = useApp()
  return <Inbox key={session?.user?.id ?? 'guest'} />
}

function Inbox() {
  const { unreadMessages } = useNotifications()
  const matrimonial = useAsync(() => matrimonyService.conversations(), [])
  const community = useAsync(() => communityService.conversations(), [])
  const [query,setQuery]=useState('')
  useMessageEvents(() => { matrimonial.reload(); community.reload() })
  const rows=[
    ...(matrimonial.data??[]).map(c=>({id:'matrimony:'+c.id,to:'/messages/'+c.id,title:c.first_name,initials:initials(c.first_name),last:c.last_at,preview:c.last_message?(c.last_mine?'You: ':'')+c.last_message:'Say salaam to begin your conversation',unread:c.unread,kind:c.closed?'Introduction ended':'Matrimony'})),
    ...(community.data??[]).map(c=>({id:'community:'+c.id,to:'/messages/community/'+c.id,title:c.title,initials:c.kind==='community_group'?'G':initials(c.title),last:c.last_at,preview:c.status==='pending'?(c.created_by_me?'Message request sent':'Message request awaiting you'):c.last_message??'Start the conversation',unread:c.unread,kind:c.kind==='community_group'?'Group':'Direct message'})),
  ].sort((a,b)=>(Date.parse(b.last)||0)-(Date.parse(a.last)||0)||a.id.localeCompare(b.id))
  const shown=rows.filter(c=>c.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const loading=matrimonial.loading||community.loading
  return (
    <div className="pt-safe">
      <Page className="pt-8 lg:pt-12">
        <Eyebrow>Inbox</Eyebrow>
        <h1 className="mt-2 flex flex-wrap items-center gap-2 text-[1.85rem] font-semibold">Messages
          {unreadMessages > 0 && <span className="rounded-pill bg-gold px-2.5 py-0.5 text-xs font-semibold text-on-gold">{unreadMessages} unread</span>}
        </h1>
        <label className="mt-5 flex h-12 items-center gap-3 rounded-2xl border border-gunmetal bg-carbon px-4">
          <Search className="size-4 shrink-0 text-silver"/><input aria-label="Search conversations" placeholder="Search conversations" value={query} onChange={e=>setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none"/>
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to={'/connections'+(query.trim()?'?q='+encodeURIComponent(query.trim()):'')}><Button size="sm" variant="outline" icon={<UserRound className="size-4"/>}>Find members</Button></Link>
          <Link to="/groups/new"><Button size="sm" variant="outline" icon={<Plus className="size-4"/>}>New group</Button></Link>
          <Link to="/groups"><Button size="sm" variant="ghost">My groups</Button></Link>
        </div>
        {matrimonial.error&&<div className="mt-4"><ErrorState message={'Matrimony: '+matrimonial.error.message} onRetry={matrimonial.reload}/></div>}
        {community.error&&<div className="mt-4"><ErrorState message={'Community: '+community.error.message} onRetry={community.reload}/></div>}
        <Card className="mb-10 mt-6 divide-y divide-gunmetal">
          {loading&&!rows.length&&[0,1,2].map(i=><div key={i} className="flex items-center gap-4 p-4"><Skeleton className="size-12 rounded-full"/><Skeleton className="h-10 flex-1"/></div>)}
          {!loading&&!shown.length&&<EmptyState icon={<MessageCircle className="size-5"/>} title={query.trim()?'No matching conversations':'No conversations yet'} body="Find members, join a group or open an accepted Matrimony introduction."/>}
          {shown.map(c=><Link key={c.id} to={c.to} className={cn("flex min-w-0 items-center gap-3 px-3 py-4 transition-colors sm:px-4",c.unread>0?"bg-gold/[0.045] hover:bg-gold/[0.07]":"hover:bg-pearl/[0.02]")}>
            <Avatar initials={c.initials} size={46} gold={c.unread>0}/>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3"><p className={cn("min-w-0 truncate text-sm",c.unread>0?"font-semibold text-pearl":"font-medium")}>{c.title}</p><span className="shrink-0 text-[0.7rem] text-silver">{relative(c.last)}</span></div>
              <div className="mt-1 flex items-center gap-3"><p className="min-w-0 flex-1 truncate text-[0.8rem] text-silver">{c.preview}</p>{c.unread>0&&<span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-gold px-1 text-[0.65rem] font-semibold text-on-gold">{c.unread>99?"99+":c.unread}</span>}</div>
              <p className="mt-1 text-[0.7rem] text-silver">{c.kind}</p>
            </div>
          </Link>)}
        </Card>
      </Page>
    </div>
  )
}

export function Thread() {
  return (
    <GuestGate title="Private messages" body="Sign in to read your messages.">
      <KeyedThread />
    </GuestGate>
  )
}

/** Remount per account and per conversation so no private state survives switching either. */
function KeyedThread() {
  const { id = '' } = useParams()
  const { session } = useApp()
  return <ThreadInner key={`${session?.user?.id ?? 'guest'}:${id}`} />
}

function ThreadInner() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const online = useOnline()
  const info = useAsync(() => matrimonyService.conversation(id), [id])
  const [msgs, setMsgs] = useState<ChatMessage[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string>()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [older, setOlder] = useState<'idle' | 'loading' | 'done'>('idle')
  const [menu, setMenu] = useState(false)
  const [sheet, setSheet] = useState<'end' | 'block' | 'report' | null>(null)
  const [removeMsg,setRemoveMsg]=useState<ChatMessage|null>(null)
  const [reportMsg, setReportMsg] = useState<ChatMessage | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const uid=useApp().session?.user?.id
  const typing=useTypingIndicator(id,uid,online&&!!info.data?.can_send)

  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const refresh = useCallback(async () => {
    try {
      const latest = await matrimonyService.messages(id)
      if (!alive.current) return // a response for a conversation we have already left
      // Discard older cached pages on refresh: an older message may have been unsent.
      setMsgs(latest)
      setOlder(latest.length<50?'done':'idle')
      setState('ready')
      void matrimonyService
        .markRead(id)
        .then(() => window.dispatchEvent(new Event(MESSAGES_READ_EVENT)))
        .catch(() => {})
    } catch (e) {
      if (!alive.current) return
      setError((e as Error).message)
      setState('error')
    }
  }, [id])
  useEffect(() => {
    setMsgs([])
    setOlder('idle')
    setState('loading')
    void refresh()
  }, [refresh])
  useMessageEvents((cid) => {
    if (cid === id || cid === '*') {
      void refresh()
      info.reload()
    }
  })
  // Block body: scrollIntoView() returns a Promise in current browsers, and an effect must return
  // nothing or a cleanup function (returning the Promise crashed React with "n is not a function").
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' })
  }, [msgs.length,typing.otherTyping])

  const loadOlder = async () => {
    if (!msgs.length) return
    setOlder('loading')
    try {
      const page = await matrimonyService.messages(id, msgs[0].created_at)
      setMsgs((cur) => [...page, ...cur])
      setOlder(page.length < 50 ? 'done' : 'idle')
    } catch (e) {
      toast((e as Error).message)
      setOlder('idle')
    }
  }

  const send = async (e: FormEvent) => {
    e.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    const temp: ChatMessage = { id: `tmp-${Date.now()}`, mine: true, body, created_at: new Date().toISOString() }
    setMsgs((m) => [...m, temp])
    typing.stop()
    setText('')
    setSending(true)
    try {
      await matrimonyService.send(id, body)
      await refresh()
    } catch (err) {
      setMsgs((m) => m.filter((x) => x.id !== temp.id))
      setText(body)
      toast((err as Error).message)
      info.reload()
    } finally {
      setSending(false)
    }
  }

  const c = info.data
  const lastMine = [...msgs].reverse().find((m) => m.mine && !m.id.startsWith('tmp-'))
  const seen = !!(c?.their_last_read_at && lastMine && c.their_last_read_at >= lastMine.created_at)

  if (info.error)
    return (
      <Page className="py-16">
        <EmptyState title="Conversation not available" body="This conversation may have been removed, or you may no longer have access to it." action={<Button variant="outline" onClick={() => nav('/messages')}>Back to messages</Button>} />
      </Page>
    )

  return (
    <div className="flex h-dvh flex-col">
      <header className="border-b border-gunmetal/60 bg-glass pt-safe backdrop-blur-2xl">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-3 lg:px-8">
          <button onClick={() => nav('/messages')} aria-label="Back" className="grid size-10 place-items-center rounded-full hover:bg-pearl/5">
            <ChevronLeft className="size-5" />
          </button>
          <Avatar initials={c ? initials(c.profile.first_name) : '·'} size={38} gold={!c?.closed} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[0.95rem] font-medium">{c?.profile.first_name ?? ' '}</p>
            <p className="text-[0.68rem] text-silver">{c ? (c.closed ? 'Introduction ended' : 'Mutual introduction · private') : ' '}</p>
          </div>
          <button onClick={() => setMenu(true)} aria-label="Conversation options" disabled={!c} className="grid size-10 place-items-center rounded-full text-silver hover:bg-pearl/5">
            <MoreHorizontal className="size-5" />
          </button>
        </div>
      </header>
      {!online && (
        <p className="flex items-center justify-center gap-2 bg-graphite py-2 text-[0.72rem] text-silver">
          <CloudOff className="size-3.5" /> You are offline — messages will load when you reconnect.
        </p>
      )}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-3 px-5 py-6 lg:px-8">
          <p className="mx-auto mb-3 flex items-center gap-2 rounded-pill border border-gunmetal px-4 py-2 text-center text-[0.68rem] text-silver">
            <ShieldCheck className="size-3.5 shrink-0 text-gold" /> You both accepted this introduction. Keep personal details private until you are comfortable.
          </p>
          {state === 'ready' && older !== 'done' && msgs.length >= 50 && (
            <button onClick={loadOlder} className="mx-auto text-xs text-gold">
              {older === 'loading' ? 'Loading…' : 'Load earlier messages'}
            </button>
          )}
          {state === 'loading' && [0, 1, 2].map((i) => <Skeleton key={i} className={cn('h-12 w-2/3 rounded-2xl', i % 2 === 1 && 'self-end')} />)}
          {state === 'error' && <ErrorState message={error} onRetry={() => void refresh()} />}
          {state === 'ready' && msgs.length === 0 && <p className="py-10 text-center text-sm text-silver">No messages yet. A respectful salaam is a good beginning.</p>}
          {msgs.map((m) => (
            <div key={m.id} className={cn('group flex animate-fade-up items-end gap-2', m.mine ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[78%] whitespace-pre-wrap break-words rounded-3xl px-4 py-3 text-[0.9rem] leading-relaxed',
                  m.mine ? 'rounded-br-md bg-gradient-to-b from-platinum to-gold text-on-gold' : 'rounded-bl-md border border-gunmetal bg-carbon text-pearl',
                  m.id.startsWith('tmp-') && 'opacity-60',
                )}
              >
                {m.body}
                <span className={cn('mt-1 block text-right text-[0.62rem]', m.mine ? 'text-on-gold/60' : 'text-silver')}>{m.id.startsWith('tmp-') ? 'Sending…' : formatTime(m.created_at)}</span>
              </div>
              {!m.removed && !m.id.startsWith('tmp-') && <button onClick={()=>setRemoveMsg(m)} aria-label="Message deletion options" className="grid size-9 shrink-0 place-items-center rounded-full text-silver hover:bg-pearl/5"><MoreHorizontal className="size-4"/></button>}
              {!m.mine && !m.removed && (
                <button onClick={() => setReportMsg(m)} aria-label="Report this message" className="mb-1 grid size-8 shrink-0 place-items-center rounded-full text-silver opacity-60 hover:bg-pearl/5 hover:opacity-100 focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100">
                  <Flag className="size-3.5" />
                </button>
              )}
            </div>
          ))}
          {seen && <p className="-mt-1 text-right text-[0.62rem] text-silver">Seen</p>}
          {typing.otherTyping&&<TypingBubble/>}
          <div ref={end} />
        </div>
      </div>
      {c && !c.can_send ? (
        <div className="border-t border-gunmetal/60 bg-glass pb-safe backdrop-blur-2xl">
          <p className="mx-auto max-w-3xl px-5 py-4 text-center text-xs text-silver lg:px-8">{c.closed
              ? 'This introduction has ended. The conversation is read-only.'
              : c.blocked_reason === 'you_not_eligible'
                ? 'Messaging opens once your matrimonial profile is approved and your identity and age are verified. Your conversation history is kept.'
                : 'Messaging is unavailable while this member’s profile is under review or unavailable. Your conversation history is kept.'}</p>
        </div>
      ) : (
        <form onSubmit={send} className="border-t border-gunmetal/60 bg-glass pb-safe backdrop-blur-2xl">
          <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-3 lg:px-8">
            <input value={text} onChange={(e) => {const next=e.target.value.slice(0,2000);setText(next);typing.onInput(next)}} onBlur={typing.stop} placeholder={online ? 'Write a message' : 'Offline'} disabled={!online || !c} aria-label="Message" className="h-12 min-w-0 flex-1 rounded-pill border border-gunmetal bg-graphite px-5 text-[0.92rem] outline-none placeholder:text-silver/70 focus:border-gold/50 disabled:opacity-60" />
            <button type="submit" aria-label="Send" disabled={!text.trim() || !online || sending || !c} className="grid size-12 place-items-center rounded-full bg-gold text-on-gold transition-all active:scale-95 disabled:opacity-40">
              <SendHorizontal className="size-4" />
            </button>
          </div>
        </form>
      )}

      {c && (
        <>
          <Sheet open={menu} onClose={() => setMenu(false)} title={c.profile.first_name}>
            <div className="flex flex-col gap-2">
              <Link to={`/matches/p/${c.profile.public_id}`} onClick={() => setMenu(false)} className="flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-pearl/5">
                <UserRound className="size-4 text-gold" /> View matrimonial profile
              </Link>
              {!c.closed && (
                <div className="flex items-center gap-3 rounded-2xl px-3 py-3">
                  <div className="flex-1">
                    <p className="text-sm">Share my photographs</p>
                    <p className="text-[0.7rem] text-silver">{c.they_share_photos ? `${c.profile.first_name} shares photographs with you.` : 'Revocable at any time. Copies already seen cannot be recalled.'}</p>
                  </div>
                  <Toggle
                    label="Share photographs"
                    checked={c.i_share_photos}
                    onChange={async (v) => {
                      try {
                        await matrimonyService.sharePhotos(c.introduction_id, v)
                        toast(v ? 'Photographs shared' : 'Photograph access revoked')
                        info.reload()
                      } catch (e) {
                        toast((e as Error).message)
                      }
                    }}
                  />
                </div>
              )}
              <button onClick={() => { setMenu(false); setSheet('report') }} className="flex items-center gap-3 rounded-2xl px-3 py-3 text-left hover:bg-pearl/5">
                <Flag className="size-4 text-gold" /> Report {c.profile.first_name}
              </button>
              {!c.closed && (
                <button onClick={() => { setMenu(false); setSheet('end') }} className="flex items-center gap-3 rounded-2xl px-3 py-3 text-left hover:bg-pearl/5">
                  <XCircle className="size-4 text-gold" /> End introduction
                </button>
              )}
              <button onClick={() => { setMenu(false); setSheet('block') }} className="flex items-center gap-3 rounded-2xl px-3 py-3 text-left text-red-300 hover:bg-pearl/5 light:text-red-700">
                <Ban className="size-4" /> Block {c.profile.first_name}
              </button>
            </div>
          </Sheet>
          <ConfirmSheet
            open={sheet === 'end'}
            onClose={() => setSheet(null)}
            title="End introduction"
            tone="danger"
            confirm="End introduction"
            body={`${c.profile.first_name} will be told that an introduction has ended, without a reason. Messaging stops and photograph access is revoked for both of you.`}
            onConfirm={async () => {
              await matrimonyService.endIntroduction(c.introduction_id)
              toast('Introduction ended')
              info.reload()
            }}
          />
          <ConfirmSheet
            open={sheet === 'block'}
            onClose={() => setSheet(null)}
            title={`Block ${c.profile.first_name}`}
            tone="danger"
            confirm="Block"
            body="The introduction ends immediately, this conversation is hidden for both of you, photograph access is revoked and you will not see each other again."
            onConfirm={async () => {
              await matrimonyService.block(c.profile.public_id)
              toast(`${c.profile.first_name} has been blocked`)
              nav('/messages', { replace: true })
            }}
          />
          <ReportSheet open={sheet === 'report'} onClose={() => setSheet(null)} pid={c.profile.public_id} name={c.profile.first_name} />
          <Sheet open={!!removeMsg} onClose={()=>setRemoveMsg(null)} title="Remove message">
            <p className="mb-3 text-xs text-silver">Unsend removes the message text for both members. Copies already seen or captured cannot be recalled. Existing safety reports are retained.</p>
            <div className="flex flex-col gap-3">
              <Button variant="outline" disabled={!online} onClick={async()=>{if(!removeMsg)return;try{await matrimonyService.removeMessage(id,removeMsg.id,false);setRemoveMsg(null);await refresh()}catch(e){toast((e as Error).message)}}}>Delete for me</Button>
              {removeMsg?.mine&&<Button variant="danger" disabled={!online} onClick={async()=>{if(!removeMsg||!window.confirm('Unsend this message for both members?'))return;try{await matrimonyService.removeMessage(id,removeMsg.id,true);setRemoveMsg(null);await refresh()}catch(e){toast((e as Error).message)}}}>Unsend for everyone</Button>}
            </div>
          </Sheet>
          <ReportSheet open={!!reportMsg} onClose={() => setReportMsg(null)} pid={c.profile.public_id} name={c.profile.first_name} messageId={reportMsg?.id} onDone={() => info.reload()} />
        </>
      )}
    </div>
  )
}
