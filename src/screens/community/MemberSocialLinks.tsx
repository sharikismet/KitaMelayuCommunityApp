import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { communityService, type SocialLinks } from '@/services/community'

const platforms=[['facebook','Facebook','facebook.com'],['instagram','Instagram','instagram.com'],['linkedin','LinkedIn','linkedin.com'],['tiktok','TikTok','tiktok.com']] as const
type Platform=typeof platforms[number][0]

export function normalizeSocialLink(platform:Platform,value:string):string{
  const raw=value.trim()
  if(!raw)return ''
  const expected=platforms.find(p=>p[0]===platform)![2]
  const url=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw)
  if(url.protocol==='http:')url.protocol='https:'
  if(url.protocol!=='https:'||url.username||url.password||url.port||![expected,'www.'+expected].includes(url.hostname)||url.pathname==='/')throw new Error('Enter a valid '+platform+' profile link.')
  return url.href
}

export function PublicSocialLinks({member}:{member:string}){
  const q=useAsync(()=>communityService.socialLinks(member),[member])
  if(q.loading||q.error||!q.data)return null
  const links=platforms.flatMap(([key,label])=>{try{const href=normalizeSocialLink(key,q.data?.[key]??'');return href?[{key,label,href}]:[]}catch{return []}})
  if(!links.length)return null
  return <div className="mt-3 flex flex-wrap gap-2">{links.map(l=><a key={l.key} href={l.href} target="_blank" rel="noopener noreferrer" className="rounded-pill border border-gold/40 px-3 py-2 text-xs text-gold">{l.label}</a>)}</div>
}

export function EditSocialLinks({member}:{member:string}){
  const [open,setOpen]=useState(false)
  return <div className="rounded-2xl border border-gunmetal p-4">
    <p className="text-sm font-medium">Social profiles</p><p className="mt-1 text-xs text-silver">Optional links are visible only to signed-in members who can discover your community profile.</p>
    <Button type="button" size="sm" variant="outline" className="mt-3" onClick={()=>setOpen(v=>!v)}>{open?'Close social links':'Edit social links'}</Button>
    {open&&<SocialEditor key={member} member={member}/>}
  </div>
}
function SocialEditor({member}:{member:string}){
  const q=useAsync(()=>communityService.socialLinks(member),[member])
  const [links,setLinks]=useState<SocialLinks>({})
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
  useEffect(()=>{if(q.data)setLinks(q.data)},[q.data])
  const save=async()=>{
    setBusy(true);setError('');setMessage('')
    try{
      const next:SocialLinks={}
      for(const [key] of platforms){const value=normalizeSocialLink(key,links[key]??'');if(value)next[key]=value}
      setLinks(await communityService.saveSocialLinks(next));setMessage('Social links saved.')
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  if(q.loading)return <Skeleton className="mt-3 h-24"/>
  if(q.error)return <ErrorState message={q.error.message} onRetry={q.reload}/>
  return <div className="mt-4 flex flex-col gap-3">
    {platforms.map(([key,label,host])=><Field key={key} label={label+' profile URL'} placeholder={host+'/yourprofile'} value={links[key]??''} onChange={e=>setLinks(v=>({...v,[key]:e.target.value}))} maxLength={500} inputMode="url"/>)}
    {error&&<p role="alert" className="text-xs text-red-300">{error}</p>}{message&&<p role="status" className="text-xs text-gold">{message}</p>}
    <Button type="button" size="sm" loading={busy} onClick={save}>Save social links</Button>
  </div>
}
