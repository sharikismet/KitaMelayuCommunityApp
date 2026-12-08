import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Camera,Images,FileUp} from 'lucide-react'
import {useApp} from '@/app/AppContext'
import {nativePlugins,takeNativePhoto} from '@/lib/nativeDevice'
import {Button} from './Button'
import {useToast} from './Toast'
/** Single upload entry point. The source chooser never uploads or saves camera images itself. */
export function PhotoSourcePicker({label,value,onChange,accept='image/jpeg,image/png,image/webp',disabled=false,idDocument=false}:{label:string;value:File|null;onChange:(f:File)=>void;accept?:string;disabled?:boolean;idDocument?:boolean}){
 const {session}=useApp()
 const uid=session?.user?.id
 const toast=useToast()
 const gallery=useRef<HTMLInputElement>(null),webCamera=useRef<HTMLInputElement>(null),dialog=useRef<HTMLDialogElement>(null)
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false)
 const epoch=useRef(0),latest=useRef({uid,disabled,onChange})
 latest.current={uid,disabled,onChange}
 useLayoutEffect(()=>{epoch.current++;setOpen(false);setBusy(false);return()=>{epoch.current++}},[uid,accept])
 useEffect(()=>{if(open&&dialog.current&&!dialog.current.open)dialog.current.showModal()},[open])
 const choose=async(camera:boolean)=>{
  dialog.current?.close();setOpen(false)
  if(disabled)return
  if(!camera){gallery.current?.click();return}
  if(!nativePlugins()?.Camera){webCamera.current?.click();return}
  const ticket=++epoch.current;setBusy(true)
  try{const photo=await takeNativePhoto(idDocument?2400:1600);if(photo&&ticket===epoch.current&&latest.current.uid===uid&&!latest.current.disabled)latest.current.onChange(photo)}
  catch{if(ticket===epoch.current)toast('Camera unavailable. Choose from gallery instead.')}
  finally{if(ticket===epoch.current)setBusy(false)}
 }
 const selected=(e:React.ChangeEvent<HTMLInputElement>)=>{const file=e.target.files?.[0];e.target.value='';if(file&&!latest.current.disabled&&latest.current.uid===uid)latest.current.onChange(file)}
 return <>
  <button type="button" disabled={disabled||busy} onClick={()=>setOpen(true)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-dashed border-gunmetal px-4 py-4 text-left text-sm text-silver hover:border-gold/40 disabled:opacity-50"><FileUp className="size-5 shrink-0 text-gold"/><span className="min-w-0 truncate">{busy?'Opening camera…':value?'Replace '+label.toLowerCase():label}</span>{value&&<span className="ml-auto shrink-0 text-xs text-gold">Selected</span>}</button>
  <input ref={gallery} type="file" accept={accept} className="hidden" onChange={selected}/>
  <input ref={webCamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={selected}/>
  {open&&<dialog ref={dialog} aria-label="Choose photo source" onClose={()=>setOpen(false)} className="fixed inset-x-0 bottom-0 top-auto m-0 mx-auto w-full max-w-md rounded-t-3xl border border-gunmetal bg-carbon p-5 pb-safe text-pearl backdrop:bg-black/60 sm:inset-0 sm:m-auto sm:rounded-3xl">
   <p className="mb-4 text-base font-semibold">Choose photo source</p>
   <div className="flex flex-col gap-2">
    <Button type="button" variant="outline" block icon={<Camera className="size-4"/>} onClick={()=>void choose(true)}>Take a photo</Button>
    <Button type="button" variant="outline" block icon={<Images className="size-4"/>} onClick={()=>void choose(false)}>{accept.includes('application/pdf')?'Choose from gallery or files':'Choose from gallery'}</Button>
    <Button type="button" variant="ghost" block onClick={()=>dialog.current?.close()}>Cancel</Button>
   </div>
  </dialog>}
 </>
}
