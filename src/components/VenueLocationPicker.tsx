import {useEffect,useRef,useState} from 'react'
import {nativePlugins} from '@/lib/nativeDevice'
import {Button} from '@/components/ui/Button'
import {InAppMosqueMap} from '@/screens/services/InAppMosqueMap'
import {validPosition,type Position,type VenueDetails} from '@/lib/osmMosques'

/** One-shot device location, never requested on mount, never stored until confirmed. */
export function VenueLocationPicker({value,onChange,label,selectMosque=false,compact=false}:{value:Position|null;onChange:(p:Position|null,details?:VenueDetails)=>void;label:string;selectMosque?:boolean;compact?:boolean}){
  const [candidate,setCandidate]=useState<Position|null>(null),[accuracy,setAccuracy]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[version,setVersion]=useState(0)
  const [details,setDetails]=useState<VenueDetails|undefined>()
  const generation=useRef(0)
  const [open,setOpen]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{if(open&&dialog.current&&!dialog.current.open)dialog.current.showModal()},[open])
  const close=()=>{generation.current++;setBusy(false);setCandidate(null);setDetails(undefined);setAccuracy(null);setError('');setOpen(false)}
  useEffect(()=>()=>{generation.current++},[])
  const choose=(p:Position,d?:VenueDetails)=>{generation.current++;setBusy(false);setCandidate(p);setDetails(d);setAccuracy(null);setError('')}
  const locate=()=>{
    const native=nativePlugins()?.Geolocation
    if(!native&&!navigator.geolocation){setError('Location is not available on this device. Choose a pin manually.');return}
    const request=++generation.current
    setBusy(true);setError('')
    const success=(p:{coords:{latitude:number;longitude:number;accuracy:number}})=>{
      if(request!==generation.current)return
      setBusy(false)
      const next=validPosition(p.coords.latitude,p.coords.longitude)
      if(!next){setError('The device returned an invalid location. Choose a pin manually.');return}
      setCandidate(next);setDetails(undefined);setAccuracy(Number.isFinite(p.coords.accuracy)?Math.round(p.coords.accuracy):null);setVersion(n=>n+1)
    }
    const failure=(e:{code?:number|string})=>{
      if(request!==generation.current)return
      setBusy(false);setError((e.code===1||e.code==='OS-PLUG-GLOC-0003')?'Location permission was denied. Choose a pin manually.':'Unable to obtain your location. Try again or choose a pin manually.')
    }
    const options={enableHighAccuracy:true,maximumAge:0,timeout:20000}
    if(native)void native.getCurrentPosition(options).then(success).catch(failure)
    else navigator.geolocation.getCurrentPosition(success,failure,options)
  }
  const confirm=()=>{
    if(!candidate)return
    onChange({lat:Number(candidate.lat.toFixed(6)),lng:Number(candidate.lng.toFixed(6))},details)
    setCandidate(null);setDetails(undefined);setAccuracy(null)
    if(compact)dialog.current?.close()
  }
  if(compact)return <div className="space-y-2">
    <p className="text-sm font-medium">{label}</p>
    <Button type="button" variant="outline" block onClick={()=>{setCandidate(value);setDetails(undefined);setOpen(true)}}>{value?'Change location on map':'Select location on map'}</Button>
    {value&&<div className="flex items-center justify-between text-xs text-gold"><span>Location selected</span><Button type="button" size="sm" variant="ghost" onClick={()=>onChange(null)}>Clear</Button></div>}
    {open&&<dialog ref={dialog} aria-label={label} onClose={close} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl border border-gunmetal bg-carbon p-3 text-pearl backdrop:bg-black/60">
      <div className="flex items-center justify-between gap-2"><p className="font-medium">{label}</p><Button type="button" size="sm" variant="ghost" onClick={()=>dialog.current?.close()}>Cancel</Button></div>
      <InAppMosqueMap key={version} chooseLocation compact initial={candidate??value} onPick={choose}/>
      <Button type="button" variant="outline" block loading={busy} onClick={locate}>Use current location</Button>
      {error&&<p role="alert" className="text-xs text-red-300">{error}</p>}
      {accuracy!==null&&accuracy>50&&<p className="text-xs text-silver">Adjust the pin if needed.</p>}
      <p className="my-2 text-xs text-silver">Only select the venue location. It may be shown publicly.</p>
      <Button type="button" block disabled={!candidate||busy} onClick={confirm}>Confirm location</Button>
    </dialog>}
  </div>
  return <div className="space-y-3 rounded-2xl border border-gunmetal p-3">
    <p className="text-sm font-medium">{label}</p>
    <p className="text-xs text-silver">Use your current location only if you are at the venue. Confirm the public or family-authorised venue pin, not your personal location. The confirmed coordinates may be visible publicly after approval. No background tracking.</p>
    <Button type="button" variant="outline" size="sm" loading={busy} onClick={locate}>Use my current location</Button>
    <InAppMosqueMap key={version} chooseLocation selectMosque={selectMosque} initial={candidate??value} onPick={choose}/>
    {candidate&&<div className="space-y-2 text-xs">{details&&<p>{details.name}{details.address?' — '+details.address:' — address not available; enter it manually.'}</p>}<p>Selected: {candidate.lat.toFixed(6)}, {candidate.lng.toFixed(6)}</p>{accuracy!==null&&<p>Device accuracy: approximately ±{accuracy} m. {accuracy>50?'Adjust the pin for a more accurate venue.':'Check the actual venue before confirming.'}</p>}<Button type="button" size="sm" onClick={confirm}>Confirm location</Button> <Button type="button" size="sm" variant="ghost" onClick={()=>{setCandidate(null);setDetails(undefined);setAccuracy(null);setVersion(n=>n+1)}}>Discard selection</Button></div>}
    {value&&<div className="flex flex-wrap items-center gap-2 text-xs text-silver"><span>Confirmed: {value.lat.toFixed(6)}, {value.lng.toFixed(6)}</span><Button type="button" size="sm" variant="ghost" onClick={()=>{generation.current++;setBusy(false);setCandidate(null);setDetails(undefined);setAccuracy(null);onChange(null);setVersion(n=>n+1)}}>Clear location</Button></div>}
    {error&&<p role="alert" className="text-xs text-red-300">{error}</p>}
  </div>
}
