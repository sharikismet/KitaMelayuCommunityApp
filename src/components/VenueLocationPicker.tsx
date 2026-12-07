import {useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/Button'
import {InAppMosqueMap} from '@/screens/services/InAppMosqueMap'
import {validPosition,type Position} from '@/lib/osmMosques'

/** One-shot device location, never requested on mount, never stored until confirmed. */
export function VenueLocationPicker({value,onChange,label}:{value:Position|null;onChange:(p:Position|null)=>void;label:string}){
  const [candidate,setCandidate]=useState<Position|null>(null),[accuracy,setAccuracy]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[version,setVersion]=useState(0)
  const generation=useRef(0)
  useEffect(()=>()=>{generation.current++},[])
  const choose=(p:Position)=>{generation.current++;setBusy(false);setCandidate(p);setAccuracy(null);setError('')}
  const locate=()=>{
    if(!navigator.geolocation){setError('Location is not available on this device. Choose a pin manually.');return}
    const request=++generation.current
    setBusy(true);setError('')
    navigator.geolocation.getCurrentPosition(p=>{
      if(request!==generation.current)return
      setBusy(false)
      const next=validPosition(p.coords.latitude,p.coords.longitude)
      if(!next){setError('The device returned an invalid location. Choose a pin manually.');return}
      setCandidate(next);setAccuracy(Number.isFinite(p.coords.accuracy)?Math.round(p.coords.accuracy):null);setVersion(n=>n+1)
    },e=>{
      if(request!==generation.current)return
      setBusy(false);setError(e.code===1?'Location permission was denied. Choose a pin manually.':'Unable to obtain your location. Try again or choose a pin manually.')
    },{enableHighAccuracy:true,maximumAge:0,timeout:20000})
  }
  const confirm=()=>{
    if(!candidate)return
    onChange({lat:Number(candidate.lat.toFixed(6)),lng:Number(candidate.lng.toFixed(6))})
    setCandidate(null);setAccuracy(null)
  }
  return <div className="space-y-3 rounded-2xl border border-gunmetal p-3">
    <p className="text-sm font-medium">{label}</p>
    <p className="text-xs text-silver">Use your current location only if you are at the venue. Confirm the public or family-authorised venue pin, not your personal location. The confirmed coordinates may be visible publicly after approval. No background tracking.</p>
    <Button type="button" variant="outline" size="sm" loading={busy} onClick={locate}>Use my current location</Button>
    <InAppMosqueMap key={version} chooseLocation initial={candidate??value} onPick={choose}/>
    {candidate&&<div className="space-y-2 text-xs"><p>Selected: {candidate.lat.toFixed(6)}, {candidate.lng.toFixed(6)}</p>{accuracy!==null&&<p>Device accuracy: approximately ±{accuracy} m. {accuracy>50?'Adjust the pin for a more accurate venue.':'Check the actual venue before confirming.'}</p>}<Button type="button" size="sm" onClick={confirm}>Confirm location</Button> <Button type="button" size="sm" variant="ghost" onClick={()=>{setCandidate(null);setAccuracy(null);setVersion(n=>n+1)}}>Discard selection</Button></div>}
    {value&&<div className="flex flex-wrap items-center gap-2 text-xs text-silver"><span>Confirmed: {value.lat.toFixed(6)}, {value.lng.toFixed(6)}</span><Button type="button" size="sm" variant="ghost" onClick={()=>{generation.current++;setBusy(false);setCandidate(null);setAccuracy(null);onChange(null);setVersion(n=>n+1)}}>Clear location</Button></div>}
    {error&&<p role="alert" className="text-xs text-red-300">{error}</p>}
  </div>
}
