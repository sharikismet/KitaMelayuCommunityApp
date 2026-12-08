import { useLayoutEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { nativePlugins, takeNativePhoto } from '@/lib/nativeDevice'
import { Button, IconButton } from './Button'
import { useToast } from './Toast'

/** Explicit capture only. Reuse the caller's existing file validation/upload path. */
export function CapturePhotoButton({onPhoto,disabled=false,label='Take photo',compact=false}:{onPhoto:(f:File)=>void|Promise<void>;disabled?:boolean;label?:string;compact?:boolean}){
 const {session}=useApp()
 const uid=session?.user?.id
 const toast=useToast()
 const [busy,setBusy]=useState(false)
 const pending=useRef(false)
 const generation=useRef(0)
 const latest=useRef({uid,disabled,onPhoto})
 latest.current={uid,disabled,onPhoto}
 useLayoutEffect(()=>{
   generation.current++
   pending.current=false
   setBusy(false)
   return()=>{generation.current++}
 },[uid])
 const capture=async()=>{
   if(!uid||pending.current||disabled)return
   const ticket=++generation.current
   pending.current=true;setBusy(true)
   try{
     const photo=await takeNativePhoto()
     if(photo&&ticket===generation.current&&latest.current.uid===uid&&!latest.current.disabled)await latest.current.onPhoto(photo)
   }catch{
     if(ticket===generation.current)toast('Camera unavailable or cancelled. You can choose an existing photo instead.')
   }finally{
     if(ticket===generation.current){pending.current=false;setBusy(false)}
   }
 }
 if(!uid||!nativePlugins()?.Camera)return null
 return compact
   ? <IconButton type="button" label={label} className="shrink-0" disabled={disabled||busy} onClick={()=>void capture()}><Camera className="size-4"/></IconButton>
   : <Button type="button" size="sm" variant="outline" loading={busy} disabled={disabled} icon={<Camera className="size-4"/>} onClick={()=>void capture()}>{label}</Button>
}
