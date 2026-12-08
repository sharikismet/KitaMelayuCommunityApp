import { CapturePhotoButton } from '@/components/ui/CapturePhotoButton'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Bookmark, Flag, Heart, ImagePlus, MessageCircle, MoreHorizontal, Send, Share2, Users } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/Field'
import { ReasonSheet, Segmented } from '@/components/ui/FormBits'
import { Sheet } from '@/components/ui/Sheet'
import { Avatar, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { useAsync } from '@/hooks/useAsync'
import { relative } from '@/lib/colombo'
import { cn } from '@/lib/asset'
import { communityService, type Post } from '@/services/community'

function Media({ path,className }: {path:string|null;className?:string}) {
  const [src,setSrc]=useState<string|null>(null)
  useEffect(()=>{ let live=true; communityService.signed(path).then(x=>live&&setSrc(x)); return()=>{live=false} },[path])
  return src?<img src={src} alt="" className={className}/>:null
}

export function Composer({group,onDone,manager=false}:{group?:string;onDone:()=>void;manager?:boolean}) {
  const [body,setBody]=useState(''),[audience,setAudience]=useState(group?'group':'members'),[file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[announcement,setAnnouncement]=useState(false)
  const toast=useToast()
  const submit=async()=>{
    if(!body.trim()) return
    setBusy(true)
    try {
      const path=file?await communityService.uploadPost(file):undefined
      await communityService.createPost(body,audience,group,path,undefined,announcement)
      setBody('');setFile(null);setAnnouncement(false);onDone();toast('Posted to the community')
    } catch(e){toast((e as Error).message)} finally{setBusy(false)}
  }
  return <Card gold className="p-5">
    <TextArea label={group?'Post to group':'Share with the community'} value={body} onChange={setBody} rows={3} placeholder="What would you like to share?" />
    {!group&&<div className="mt-4"><Segmented label="Audience" value={audience} onChange={setAudience} options={[[ 'members','Members'],['connections','Connections']]}/></div>}
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-pill border border-gunmetal px-4 text-xs text-silver hover:text-gold">
        <ImagePlus className="size-4"/>{file?file.name:'Gallery'}<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e=>setFile(e.target.files?.[0]??null)}/>
      </label>
      <CapturePhotoButton disabled={busy} onPhoto={setFile}/>
      {file&&<Button type="button" size="sm" variant="ghost" disabled={busy} onClick={()=>setFile(null)}>Remove photo</Button>}
      {manager&&<button onClick={()=>setAnnouncement(v=>!v)} className={cn('h-9 rounded-pill border px-4 text-xs',announcement?'border-gold text-gold':'border-gunmetal text-silver')}>Announcement</button>}
      <Button className="ml-auto" size="sm" loading={busy} disabled={!body.trim()} icon={<Send className="size-3.5"/>} onClick={submit}>Post</Button>
    </div>
  </Card>
}

export function PostCard({post,onChanged,compact=false}:{post:Post;onChanged:()=>void;compact?:boolean}) {
  const toast=useToast(),[comments,setComments]=useState(false),[menu,setMenu]=useState(false),[report,setReport]=useState(false),[editing,setEditing]=useState(false),[body,setBody]=useState(post.body)
  const react=async()=>{try{await communityService.react(post.id,post.reaction?null:'like');onChanged()}catch(e){toast((e as Error).message)}}
  return <Card className="p-5">
    <div className="flex items-center gap-3">
      <Link to={`/members/${post.author.id}`}><Avatar initials={post.author.name.split(' ').map(x=>x[0]).slice(0,2).join('')} size={40}/></Link>
      <div className="min-w-0 flex-1"><Link to={`/members/${post.author.id}`} className="text-sm font-medium">{post.author.name}</Link><p className="text-xs text-silver">{post.group_name??(post.audience==='connections'?'Connections':'Community')} · {relative(post.created_at)}</p></div>
      {post.announcement&&<span className="rounded-pill border border-gold/40 px-2 py-1 text-[0.6rem] uppercase tracking-wider text-gold">Announcement</span>}
      <button aria-label="Post options" onClick={()=>setMenu(true)} className="grid size-9 place-items-center text-silver"><MoreHorizontal className="size-4"/></button>
    </div>
    {editing?<div className="mt-4"><TextArea label="Edit post" value={body} onChange={setBody} rows={3}/><Button className="mt-3" size="sm" onClick={async()=>{await communityService.editPost(post.id,body);setEditing(false);onChanged()}}>Save changes</Button></div>
      :<p className={cn('mt-4 whitespace-pre-wrap text-[0.92rem] leading-relaxed text-pearl/90',compact&&'line-clamp-4')}>{post.body}</p>}
    <Media path={post.image_path} className="mt-4 aspect-[16/10] w-full rounded-2xl object-cover"/>
    <div className="mt-4 flex items-center gap-1 border-t border-gunmetal pt-3 text-xs text-silver">
      <button onClick={react} className={cn('flex h-9 items-center gap-1.5 rounded-pill px-3',post.reaction&&'text-gold')}><Heart className={cn('size-4',post.reaction&&'fill-gold')}/>{post.reaction_count}</button>
      <button onClick={()=>setComments(true)} className="flex h-9 items-center gap-1.5 rounded-pill px-3"><MessageCircle className="size-4"/>{post.comment_count}</button>
      {!compact&&<button onClick={async()=>{await communityService.createPost(`Shared from ${post.author.name}`,'members',undefined,undefined,post.id);toast('Shared to your feed')}} className="flex h-9 items-center gap-1.5 rounded-pill px-3"><Share2 className="size-4"/> Share</button>}
      <button onClick={async()=>{await communityService.save(post.id,!post.saved);onChanged()}} className={cn('ml-auto grid size-9 place-items-center',post.saved&&'text-gold')} aria-label="Save post"><Bookmark className={cn('size-4',post.saved&&'fill-gold')}/></button>
    </div>
    <Sheet open={menu} onClose={()=>setMenu(false)} title="Post options"><div className="flex flex-col gap-2">
      {post.mine&&<button onClick={()=>{setMenu(false);setEditing(true)}} className="rounded-2xl px-4 py-3 text-left hover:bg-pearl/5">Edit post</button>}
      {post.mine&&<button onClick={async()=>{await communityService.deletePost(post.id);setMenu(false);onChanged()}} className="rounded-2xl px-4 py-3 text-left text-red-300 hover:bg-pearl/5">Delete post</button>}
      {!post.mine&&<button onClick={()=>{setMenu(false);setReport(true)}} className="flex items-center gap-3 rounded-2xl px-4 py-3 text-left hover:bg-pearl/5"><Flag className="size-4 text-gold"/>Report post</button>}
    </div></Sheet>
    <Comments open={comments} onClose={()=>setComments(false)} post={post} onChanged={onChanged}/>
    <ReasonSheet open={report} onClose={()=>setReport(false)} title="Report post" description="Moderators will see this post and your reason." confirm="Submit report" onConfirm={async reason=>{await communityService.report('post',post.id,reason);toast('Report submitted')}}/>
  </Card>
}

function Comments({open,onClose,post,onChanged}:{open:boolean;onClose:()=>void;post:Post;onChanged:()=>void}) {
  const q=useAsync(()=>open?communityService.comments(post.id):Promise.resolve([]),[open,post.id]),[text,setText]=useState(''),[parent,setParent]=useState<string|null>(null),toast=useToast()
  return <Sheet open={open} onClose={onClose} title="Comments"><div className="flex flex-col gap-4">
    {q.loading&&<Skeleton className="h-24"/>}{q.data?.map(c=><div key={c.id} className={cn('rounded-2xl border border-gunmetal p-4',c.parent_id&&'ml-6')}>
      <div className="flex items-center justify-between"><Link to={`/members/${c.author.id}`} className="text-xs font-medium text-gold">{c.author.name}</Link><span className="text-[0.65rem] text-silver">{relative(c.created_at)}</span></div>
      <p className="mt-2 text-sm">{c.body}</p><button onClick={()=>setParent(c.id)} className="mt-2 text-[0.68rem] text-gold">Reply</button>{c.mine&&<><button onClick={async()=>{const next=prompt('Edit comment',c.body);if(next?.trim()){await communityService.editComment(c.id,next);q.reload()}}} className="ml-3 mt-2 text-[0.68rem] text-gold">Edit</button><button onClick={async()=>{await communityService.deleteComment(c.id);q.reload();onChanged()}} className="ml-3 mt-2 text-[0.68rem] text-red-300">Delete</button></>}
    </div>)}
    <TextArea label={parent?'Write a reply':'Add a comment'} value={text} onChange={setText} rows={2}/>{parent&&<button className="text-left text-xs text-silver" onClick={()=>setParent(null)}>Cancel reply</button>}<Button disabled={!text.trim()} onClick={async()=>{try{await communityService.comment(post.id,text,parent??undefined);setText('');setParent(null);q.reload();onChanged()}catch(e){toast((e as Error).message)}}}>{parent?'Reply':'Comment'}</Button>
  </div></Sheet>
}

export function FeedList({group,saved=false,limit}:{group?:string;saved?:boolean;limit?:number}) {
  const q=useAsync(()=>communityService.feed(undefined,group,saved),[group,saved]),[all,setAll]=useState<Post[]>([]),[more,setMore]=useState(false),[done,setDone]=useState(false)
  useEffect(()=>{if(q.data)setAll(q.data)},[q.data])
  if(q.error)return <ErrorState message={q.error.message} onRetry={q.reload}/>
  if(q.loading)return <><Skeleton className="h-52 rounded-card"/><Skeleton className="h-52 rounded-card"/></>
  const shown=limit?all.slice(0,limit):all
  if(!shown.length)return <EmptyState icon={<Users className="size-5"/>} title={saved?'No saved posts':'No posts yet'} body={saved?'Posts you save appear here.':'Be the first to start a respectful community conversation.'}/>
  return <>{shown.map(p=><PostCard key={p.id} post={p} compact={!!limit} onChanged={q.reload}/>)}{!limit&&!done&&all.length>=20&&<Button variant="ghost" loading={more} onClick={async()=>{setMore(true);const page=await communityService.feed(all.at(-1)?.created_at,group,saved);setAll(v=>[...v,...page]);setDone(page.length<20);setMore(false)}}>Load older posts</Button>}</>
}

function CommunityFeedInner(){
  const [saved,setSaved]=useState(false),[version,setVersion]=useState(0)
  return <><PageHeader title="Community"/><Page className="grid gap-6 py-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
    <main className="flex min-w-0 flex-col gap-4"><Composer onDone={()=>setVersion(v=>v+1)}/><div className="flex gap-2"><button onClick={()=>setSaved(false)} className={cn('rounded-pill border px-4 py-2 text-xs',!saved?'border-gold text-gold':'border-gunmetal text-silver')}>Latest</button><button onClick={()=>setSaved(true)} className={cn('rounded-pill border px-4 py-2 text-xs',saved?'border-gold text-gold':'border-gunmetal text-silver')}>Saved</button></div><div key={version} className="flex flex-col gap-4"><FeedList saved={saved}/></div></main>
    <aside><Card gold className="p-5"><p className="text-sm font-semibold">A respectful shared space</p><p className="mt-2 text-xs leading-relaxed text-silver">Posts are visible only to their chosen audience. Matrimony and Family Roots details never appear here.</p><Link to="/groups" className="mt-4 inline-flex text-xs font-medium text-gold">Explore community groups</Link></Card></aside>
  </Page></>
}

export function CommunityFeed(){return <GuestGate title="Community feed" body="Sign in to see member posts, groups and connections."><CommunityFeedInner/></GuestGate>}
export function HomeFeed(){const {session}=useApp();return session?.kind==='guest'?<Card className="p-6 text-center"><p className="text-sm font-medium">Member community feed</p><p className="mt-2 text-xs text-silver">Sign in to see posts shared with the community.</p></Card>:<div className="flex flex-col gap-4"><FeedList limit={2}/></div>}
