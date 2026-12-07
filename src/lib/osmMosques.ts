export type Position={lat:number;lng:number}
export type Bounds={south:number;west:number;north:number;east:number}
export type VenueDetails={name:string;address:string}
export type OsmMosque={id:string;name:string;position:Position;url:string;address:string}
/** Only use actual source tags; missing street/town stays editable, never fabricated. */
export function osmAddress(tags:Record<string,unknown>|undefined):string{
  const read=(k:string)=>typeof tags?.[k]==='string'?String(tags[k]).trim():''
  return (read('addr:full')||[ [read('addr:housenumber'),read('addr:street')].filter(Boolean).join(' '),read('addr:place'),read('addr:suburb'),read('addr:city')||read('addr:town')||read('addr:village'),read('addr:postcode')].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(', ')).slice(0,300)
}
export function validPosition(lat:unknown,lng:unknown):Position|null{
  if(typeof lat!=='number'||typeof lng!=='number'||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return null
  return {lat,lng}
}
// A deliberately local, bounded, explicit search. No background or location requests.
export function mosqueQuery(b:Bounds){
  if(!validPosition(b.south,b.west)||!validPosition(b.north,b.east)||b.north<=b.south||b.east<=b.west||b.north-b.south>0.5||b.east-b.west>0.5)throw new Error('Zoom in to a smaller area before searching.')
  const box=[b.south,b.west,b.north,b.east].map(n=>n.toFixed(5)).join(',')
  return '[out:json][timeout:15];(nwr["amenity"="place_of_worship"]["religion"="muslim"]('+box+');nwr["building"="mosque"]('+box+'););out center 300;'
}
export function parseOsmMosques(raw:unknown):OsmMosque[]{
  if(!raw||typeof raw!=='object'||!('elements' in raw)||!Array.isArray(raw.elements))throw new Error('Invalid response from the public mosque search.')
  const result=new Map<string,OsmMosque>()
  for(const el of raw.elements.slice(0,300)){
    if(!el||!['node','way','relation'].includes(el.type)||!Number.isSafeInteger(el.id)||el.id<=0)continue
    const p=validPosition(el.lat??el.center?.lat,el.lon??el.center?.lon)
    if(!p)continue
    const name=[el.tags?.['name:en'],el.tags?.name].find(n=>typeof n==='string'&&n.trim())??'Unnamed mosque'
    const id=el.type+'/'+el.id
    result.set(id,{id,name:String(name).slice(0,180),position:p,url:'https://www.openstreetmap.org/'+id,address:osmAddress(el.tags)})
  }
  return [...result.values()]
}
let lastRequest=0
const cache=new Map<string,{expires:number;data:OsmMosque[]}>()
export async function discoverOsmMosques(bounds:Bounds,signal:AbortSignal){
  const query=mosqueQuery(bounds)
  const stored=cache.get(query)
  if(stored&&stored.expires>Date.now())return stored.data
  if(Date.now()-lastRequest<15000)throw new Error('Please wait 15 seconds between new area searches.')
  lastRequest=Date.now()
  const response=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',body:new URLSearchParams({data:query}),signal,credentials:'omit',referrerPolicy:'strict-origin-when-cross-origin'})
  if(!response.ok)throw new Error('Public mosque search is temporarily unavailable. Try again later; Kita pins remain available.')
  const raw=await response.json()
  if(raw?.remark)throw new Error('Public mosque search did not complete. Try a smaller area later.')
  const data=parseOsmMosques(raw)
  if(cache.size>=12)cache.delete(cache.keys().next().value!)
  cache.set(query,{expires:Date.now()+300000,data})
  return data
}
