import {useCallback,useEffect,useRef,useState} from 'react'
import {supabase} from '@/lib/supabase'
/** No draft content leaves the input. Poll only the open, sendable thread;
 * the database validates both participants and expires the status in six seconds.
 */
export function useTypingIndicator(id:string,uid:string|undefined,enabled:boolean){
 const [otherTyping,setOtherTyping]=useState(false)
 const last=useRef(0),stopTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),sent=useRef(false)
 const pending=useRef(Promise.resolve()),allowed=useRef(enabled)
 allowed.current=enabled
 const signal=useCallback((active:boolean)=>{
  if(!uid||!id)return
  pending.current=pending.current.catch(()=>{}).then(async()=>{
   if(active&&(!allowed.current||document.visibilityState!=='visible'))return
   try{await supabase.rpc('set_conversation_typing',{_cid:id,_expected_user:uid,_active:active})}catch{}
  })
 },[id,uid])
 const stop=useCallback(()=>{
  if(stopTimer.current)clearTimeout(stopTimer.current)
  stopTimer.current=undefined
  if(sent.current){sent.current=false;last.current=0;signal(false)}
 },[signal])
 const onInput=useCallback((text:string)=>{
  if(!enabled||!text.trim()||document.visibilityState!=='visible'){stop();return}
  if(!sent.current||Date.now()-last.current>=2500){last.current=Date.now();sent.current=true;signal(true)}
  if(stopTimer.current)clearTimeout(stopTimer.current)
  stopTimer.current=setTimeout(stop,3000)
 },[enabled,signal,stop])
 useEffect(()=>{
  let alive=true,inFlight=false
  setOtherTyping(false)
  if(!enabled||!uid||!id){stop();return}
  const poll=async()=>{
   if(!alive||inFlight||document.visibilityState!=='visible')return
   inFlight=true
   try{const {data,error}=await supabase.rpc('get_conversation_typing',{_cid:id,_expected_user:uid});if(alive&&document.visibilityState==='visible')setOtherTyping(!error&&data===true)}
   catch{if(alive)setOtherTyping(false)}
   finally{inFlight=false}
  }
  const visibility=()=>{if(document.visibilityState==='visible')void poll();else{stop();setOtherTyping(false)}}
  void poll()
  const timer=setInterval(()=>void poll(),2500)
  document.addEventListener('visibilitychange',visibility)
  return()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',visibility);stop()}
 },[id,uid,enabled,stop])
 return {otherTyping:enabled&&otherTyping,onInput,stop}
}
