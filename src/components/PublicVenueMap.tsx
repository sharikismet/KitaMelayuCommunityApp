import {Navigation} from 'lucide-react'
import {InAppMosqueMap} from '@/screens/services/InAppMosqueMap'
import {googleNavigationUrl,mapUrlPosition,trustedGoogleMapUrl} from '@/lib/venueMaps'
import type {Position} from '@/lib/osmMosques'

/** Public venue only: never infer exact pins from names, districts or shortened links. */
export function PublicVenueMap({position,place='',mapUrl}:{position?:Position|null;place?:string;mapUrl?:string|null}){
  const p=position??mapUrlPosition(mapUrl)
  const href=googleNavigationUrl(p,place)||trustedGoogleMapUrl(mapUrl)
  const legacy=!p?trustedGoogleMapUrl(mapUrl):null
  if(!p&&!href)return null
  return <div className="mt-3 space-y-2">
    {p?<InAppMosqueMap venueOnly initial={p}/>:<p className="text-xs text-silver">Exact map pin not yet provided. Use directions or ask the organiser to confirm the pin.</p>}
    {href&&<a className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-gold/40 px-3 text-sm text-gold" href={href} target="_blank" rel="noopener noreferrer"><Navigation className="size-4"/>Open in Google Maps · Directions</a>}
    {legacy&&legacy!==href&&<a className="block text-xs text-gold underline" href={legacy} target="_blank" rel="noopener noreferrer">Open original map link</a>}
  </div>
}
