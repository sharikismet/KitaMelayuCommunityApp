import {useTypingIndicator} from '@/hooks/useTypingIndicator'
import {TypingBubble} from '@/components/ui/TypingBubble'
import {useOnline} from '@/hooks/useOnline'
import { CapturePhotoButton } from '@/components/ui/CapturePhotoButton'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Ban, ChevronLeft, Flag, ImagePlus, MessageCircle, SendHorizontal, ShieldCheck } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { MESSAGES_READ_EVENT } from '@/app/Notifications'
import { Button } from '@/components/ui/Button'
import { ReasonSheet } from '@/components/ui/FormBits'
import { Avatar, Card, EmptyState, ErrorState, Skeleton, Toggle } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { useAsync } from '@/hooks/useAsync'
import { formatTime, relative } from '@/lib/colombo'
import { supabase } from '@/lib/supabase'
import { communityService, type CommunityMessage } from '@/services/community'

export function CommunityInbox(){
  const {session}=useApp()
  return <CommunityInboxInner key={session?.user?.id??'guest'}/>
}
function CommunityInboxInner(){
  const q=useAsync(()=>communityService.conversations(),[]),{session}=useApp(),uid=session?.user?.id
  useEffect(()=>{if(!uid)return;const ch=supabase.channel(`community-inbox:${uid}`).on('postgres_changes',{event:'INSERT',schema:'public',table:'message_events',filter:`user_id=eq.${uid}`},()=>q.reload()).subscribe();return()=>{void supabase.removeChannel(ch)}},[uid]) // eslint-disable-line react-hooks/exhaustive-deps
  if(q.error)return <ErrorState message={q.error.message} onRetry={q.reload}/>
  return <Card className="divide-y divide-gunmetal">{q.loading&&[1,2].map(x=><Skeleton key={x} className="m-4 h-16"/>)}{q.data?.map(c=><Link key={c.id} to={`/messages/community/${c.id}`} className="flex items-center gap-4 p-4 hover:bg-pearl/[0.02]"><Avatar initials={c.kind==='community_group'?'G':c.title.split(' ').map(x=>x[0]).slice(0,2).join('')} size={46} gold={c.unread>0}/><div className="min-w-0 flex-1"><div className="flex justify-between gap-3"><p className="truncate text-sm font-medium">{c.title}</p><span className="text-[0.65rem] text-silver">{relative(c.last_at)}</span></div><p className="mt-1 truncate text-xs text-silver">{c.status==='pending'?(c.created_by_me?'Message request sent':'Message request awaiting you'):c.last_message??'Start the conversation'}</p><p className="mt-1 text-[0.6rem] uppercase tracking-wider text-gold">{c.kind==='community_group'?'Group conversation':'Community message'}</p></div>{c.unread>0&&<span className="grid size-5 place-items-center rounded-full bg-gold text-[0.6rem] text-on-gold">{c.unread}</span>}</Link>)}{!q.loading&&!q.data?.length&&<EmptyState icon={<MessageCircle className="size-5"/>} title="No community conversations" body="Connect with members or join a group to begin."/ >}</Card>
}

export function CommunityThread(){
  const {session}=useApp(),{id=''}=useParams()
  return <ThreadInner key={`${session?.user?.id??'guest'}:${id}`}/>
}
function ThreadInner(){
  const {id=''}=useParams(),nav=useNavigate(),toast=useToast(),info=useAsync(()=>communityService.conversation(id),[id])
  const [msgs,setMsgs]=useState<CommunityMessage[]>([]),[text,setText]=useState(''),[file,setFile]=useState<File|null>(null),[sending,setSending]=useState(false),[older,setOlder]=useState(false),[report,setReport]=useState<CommunityMessage|null>(null),end=useRef<HTMLDivElement>(null)
  const refresh=useCallback(async()=>{const next=await communityService.messages(id);setMsgs(next);await communityService.markRead(id);window.dispatchEvent(new Event(MESSAGES_READ_EVENT))},[id])
  useEffect(()=>{setMsgs([]);void refresh().catch(()=>{})},[refresh])
  const {session}=useApp(),uid=session?.user?.id
  const online=useOnline()
  const typing=useTypingIndicator(id,uid,online&&!!info.data?.can_send)
  useEffect(()=>{end.current?.scrollIntoView({behavior:'smooth'})},[msgs.length,typing.otherTyping])
  useEffect(()=>{if(!uid)return;const ch=supabase.channel(`community-thread:${uid}:${id}`).on('postgres_changes',{event:'INSERT',schema:'public',table:'message_events',filter:`user_id=eq.${uid}`},p=>{if(String((p.new as {conversation_id:string}).conversation_id)===id)void refresh()}).subscribe();return()=>{void supabase.removeChannel(ch)}},[uid,id,refresh])
  const send=async(e:FormEvent)=>{e.preventDefault();if((!text.trim()&&!file)||sending)return;setSending(true);try{const path=file?await communityService.uploadMessage(file):undefined;await communityService.sendMessage(id,text,path);typing.stop();setText('');setFile(null);await refresh()}catch(err){toast((err as Error).message)}finally{setSending(false)}}
  const c=info.data
  return <div className="flex h-dvh flex-col"><header className="border-b border-gunmetal bg-glass pt-safe"><div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-3"><button onClick={()=>nav('/messages')} className="grid size-10 place-items-center" aria-label="Back"><ChevronLeft className="size-5"/></button><Avatar initials={c?.kind==='community_group'?'G':c?.title.split(' ').map(x=>x[0]).slice(0,2).join('')??'·'} size={38} gold/><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{c?.title}</p><p className="text-[0.68rem] text-silver">{c?.kind==='community_group'?'Members-only group':'Community conversation'}</p></div>{c?.profile&&<button aria-label="Block member" onClick={async()=>{if(confirm(`Block ${c.title}?`)){await communityService.block(c.profile!.id);nav('/messages')}}} className="grid size-9 place-items-center text-silver"><Ban className="size-4"/></button>}{c&&<Toggle label="Mute conversation" checked={c.muted} onChange={async v=>{await communityService.mute(id,v);info.reload()}}/>}</div></header>
    {info.error?<ErrorState message={info.error.message}/>:<div className="flex-1 overflow-y-auto"><div className="mx-auto flex max-w-3xl flex-col gap-3 px-5 py-6"><p className="mx-auto flex items-center gap-2 rounded-pill border border-gunmetal px-4 py-2 text-[0.68rem] text-silver"><ShieldCheck className="size-3.5 text-gold"/>Private to accepted members. Reported messages share only that message with moderators.</p>{msgs.length>=50&&<button disabled={older} className="mx-auto text-xs text-gold" onClick={async()=>{setOlder(true);const page=await communityService.messages(id,msgs[0]?.created_at);setMsgs(v=>[...page,...v]);setOlder(false)}}>{older?'Loading…':'Load earlier messages'}</button>}{msgs.map(m=><div key={m.id} className={`group flex gap-2 ${m.mine?'justify-end':'justify-start'}`}><div className={`max-w-[78%] rounded-3xl px-4 py-3 text-sm ${m.mine?'rounded-br-md bg-gold text-on-gold':'rounded-bl-md border border-gunmetal bg-carbon'}`}>{c?.kind==='community_group'&&!m.mine&&<p className="mb-1 text-[0.65rem] font-medium text-gold">{m.sender.name}</p>}<p className="whitespace-pre-wrap">{m.body}</p><MessageMedia path={m.attachment_path}/><span className="mt-1 block text-right text-[0.6rem] opacity-60">{formatTime(m.created_at)}</span></div>{!m.mine&&<button aria-label="Report message" onClick={()=>setReport(m)} className="self-end p-2 text-silver"><Flag className="size-3.5"/></button>}</div>)}{typing.otherTyping&&<TypingBubble/>}<div ref={end}/></div></div>}
    {c?.status==='pending'&&!c.created_by_me?<div className="border-t border-gunmetal p-4"><div className="mx-auto flex max-w-md gap-2"><Button block onClick={async()=>{await communityService.respondMessage(id,true);info.reload()}}>Accept message request</Button><Button block variant="ghost" onClick={async()=>{await communityService.respondMessage(id,false);nav('/messages')}}>Decline</Button></div></div>:c?.can_send?<form onSubmit={send} className="border-t border-gunmetal bg-glass pb-safe"><div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-3"><label className="grid size-11 cursor-pointer place-items-center rounded-full border border-gunmetal text-silver" aria-label="Choose image from gallery"><ImagePlus className="size-4"/><input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e=>setFile(e.target.files?.[0]??null)}/></label><CapturePhotoButton compact disabled={sending} onPhoto={setFile}/><input value={text} onChange={e=>{const next=e.target.value.slice(0,2000);setText(next);typing.onInput(next)}} onBlur={typing.stop} placeholder={file?file.name:'Write a message'} className="h-12 min-w-0 flex-1 rounded-pill border border-gunmetal bg-graphite px-5 text-sm outline-none"/><button disabled={(!text.trim()&&!file)||sending} className="grid size-12 place-items-center rounded-full bg-gold text-on-gold disabled:opacity-40" aria-label="Send"><SendHorizontal className="size-4"/></button></div></form>:<p className="border-t border-gunmetal p-4 text-center text-xs text-silver">{c?.created_by_me?'Waiting for this member to accept your message request.':'This conversation is read-only.'}</p>}
    <ReasonSheet open={!!report} onClose={()=>setReport(null)} title="Report message" description="Moderators see this message, its attachment and your reason — not the rest of the conversation." confirm="Submit report" onConfirm={async reason=>{if(report)await communityService.report('message',report.id,reason);toast('Report submitted')}}/>
  </div>
}
function MessageMedia({path}:{path:string|null}){const [src,setSrc]=useState<string|null>(null);useEffect(()=>{let live=true;communityService.signed(path).then(x=>live&&setSrc(x));return()=>{live=false}},[path]);return src?<img src={src} alt="Private attachment" className="mt-2 max-h-72 rounded-xl object-cover"/>:null}
