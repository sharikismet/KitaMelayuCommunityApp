import {nativePlugins} from '@/lib/nativeDevice'
import {useEffect,useRef,useState} from 'react'
import {Link} from 'react-router'
import {Button} from '@/components/ui/Button'
import {Card} from '@/components/ui/primitives'
import {googleNavigationUrl} from '@/lib/venueMaps'
import {useAsync} from '@/hooks/useAsync'
import {communityServices,type MosquePin} from '@/services/communityServices'
import {discoverOsmMosques,validPosition,type Position,type OsmMosque,type VenueDetails} from '@/lib/osmMosques'

type LeafletMap={setView:(p:[number,number],z:number)=>LeafletMap;getBounds:()=>{getSouth:()=>number;getWest:()=>number;getNorth:()=>number;getEast:()=>number};on:(event:string,cb:(e:{latlng:Position})=>void)=>LeafletMap;remove:()=>void}
type Layer={addTo:(map:LeafletMap)=>Layer;on:(event:string,cb:()=>void)=>Layer;remove:()=>void;bindTooltip:(node:HTMLElement)=>Layer}
type Leaflet={map:(el:HTMLElement,options:Record<string,unknown>)=>LeafletMap;tileLayer:(url:string,opts:Record<string,unknown>)=>Layer;marker:(p:[number,number],opts:Record<string,unknown>)=>Layer;divIcon:(opts:Record<string,unknown>)=>unknown}
let sdk:Promise<Leaflet>|undefined
// Fixed, integrity-checked Leaflet distribution, loaded only when a map is opened.
// No Google SDK, billing or secrets. The browser's normal tile cache is retained.
function loadLeaflet(){
  if(!sdk)sdk=new Promise<Leaflet>((resolve,reject)=>{
    const w=window as unknown as {L?:Leaflet}
    const css=document.createElement('link'),script=document.createElement('script')
    css.rel='stylesheet';css.href='https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';css.integrity='sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';css.crossOrigin='anonymous'
    script.src='https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';script.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';script.crossOrigin='anonymous';script.async=true
    let cssReady=false,jsReady=false,done=false
    const fail=()=>{if(done)return;done=true;clearTimeout(timer);css.remove();script.remove();sdk=undefined;reject(new Error('Map library unavailable. Please retry or use the mosque directory.'))}
    const finish=()=>{if(done||!cssReady||!jsReady)return;if(!w.L){fail();return}done=true;clearTimeout(timer);resolve(w.L)}
    const timer=window.setTimeout(fail,20000)
    css.onload=()=>{cssReady=true;finish()};script.onload=()=>{jsReady=true;finish()};css.onerror=fail;script.onerror=fail
    document.head.append(css,script)
  })
  return sdk
}
const tileURL=String(import.meta.env.VITE_OSM_TILE_URL||'https://tile.openstreetmap.org/{z}/{x}/{y}.png')
const clear=(layers:Layer[])=>{layers.forEach(x=>x.remove());layers.length=0}
type Session={L:Leaflet;map:LeafletMap}
type Selection={position:Position;title:string;source:string;description?:string;id?:string;url?:string}
function pin(s:Session,p:Position,title:string,kind:'K'|'O'|'P'|'U',onClick?:()=>void){
  const color=kind==='K'?'#C9AA73':kind==='O'?'#3677c5':kind==='U'?'#2563eb':'#16a34a'
  const icon=s.L.divIcon({className:'',html:'<span style="display:grid;place-items:center;width:30px;height:30px;border-radius:50%;border:2px solid white;background:'+color+';color:#111;font-weight:bold;box-shadow:0 2px 5px #0006">'+kind+'</span>',iconSize:[30,30],iconAnchor:[15,15]})
  const label=document.createElement('span');label.textContent=title
  const marker=s.L.marker([p.lat,p.lng],{icon,title,alt:title,keyboard:true}).addTo(s.map).bindTooltip(label)
  if(onClick)marker.on('click',onClick)
  return marker
}
export function OsmMosqueMap({district='',initial,chooseLocation,venueOnly,selectMosque,compact=false,onPick}:{district?:string;initial?:Position|null;chooseLocation?:boolean;venueOnly?:boolean;selectMosque?:boolean;compact?:boolean;onPick?:(p:Position,details?:VenueDetails)=>void}){
  const pins=useAsync(()=>(chooseLocation&&!selectMosque)||venueOnly?Promise.resolve([] as MosquePin[]):communityServices.mosquePins(district),[district,chooseLocation,venueOnly,selectMosque])
  const [opened,setOpened]=useState(compact),[attempt,setAttempt]=useState(0),[ready,setReady]=useState(false),[error,setError]=useState(''),[tileError,setTileError]=useState(false),[searching,setSearching]=useState(false),[osm,setOsm]=useState<OsmMosque[]|null>(null),[selected,setSelected]=useState<Selection|null>(null)
  const [locationStatus,setLocationStatus]=useState(''),[locating,setLocating]=useState(false)
  const location=useRef<Layer[]>([]),locationGeneration=useRef(0),interacted=useRef(false)
  const host=useRef<HTMLDivElement>(null),session=useRef<Session|null>(null),community=useRef<Layer[]>([]),external=useRef<Layer[]>([]),picked=useRef<Layer[]>([]),request=useRef<AbortController|null>(null),pickRef=useRef(onPick),initialRef=useRef(initial)
  pickRef.current=onPick;initialRef.current=initial
  const selectVenue=(s:Session,p:Position,details?:VenueDetails)=>{interacted.current=true;clear(picked.current);picked.current.push(pin(s,p,details?.name||'Selected venue location','P'));pickRef.current?.(p,details)}
  const locate=(s:Session,automatic=false)=>{
    const native=nativePlugins()?.Geolocation
    if(!native&&!navigator.geolocation){setLocationStatus('Device location unavailable. Move the map manually.');return}
    const generation=++locationGeneration.current;setLocating(true);setLocationStatus('')
    const success=(g:{coords:{latitude:number;longitude:number;accuracy:number}})=>{
      if(session.current!==s||generation!==locationGeneration.current)return
      setLocating(false);const p=validPosition(g.coords.latitude,g.coords.longitude)
      if(!p){setLocationStatus('Invalid device location. Move the map manually.');return}
      clear(location.current);location.current.push(pin(s,p,'Your current location','U'))
      if(!automatic||!interacted.current)s.map.setView([p.lat,p.lng],15)
      setLocationStatus('Your current location is marked U. It is not saved as a venue.')
    }
    const failure=()=>{if(session.current!==s||generation!==locationGeneration.current)return;setLocating(false);setLocationStatus('Location unavailable or permission denied. Move the map manually.')}
    const options={enableHighAccuracy:true,maximumAge:0,timeout:15000}
    if(native)void native.getCurrentPosition(options).then(success).catch(failure)
    else navigator.geolocation.getCurrentPosition(success,failure,options)
  }
  useEffect(()=>{
    if(!opened||!host.current)return
    const el=host.current;let active=true;setReady(false);setError('');setTileError(false);setLocating(false);setLocationStatus('');interacted.current=false
    void (async()=>{
      try{
        const L=await loadLeaflet();if(!active)return
        const p=initialRef.current??{lat:7.8731,lng:80.7718}
        const map=L.map(el,{scrollWheelZoom:false,worldCopyJump:false,maxZoom:19}).setView([p.lat,p.lng],initialRef.current?16:7)
        const s={L,map};session.current=s
        L.tileLayer(tileURL,{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',referrerPolicy:'strict-origin-when-cross-origin'}).addTo(map).on('tileerror',()=>{if(active)setTileError(true)})
        map.on('dragstart',()=>{interacted.current=true});map.on('zoomstart',()=>{interacted.current=true})
        if(chooseLocation)map.on('click',e=>{const pos=validPosition(e.latlng.lat,e.latlng.lng);if(pos)selectVenue(s,pos)})
        if(initialRef.current)picked.current.push(pin(s,initialRef.current,'Selected venue location','P'))
        setReady(true)
        if(!initialRef.current&&!venueOnly)locate(s,true)
      }catch(e){if(active)setError((e as Error).message)}
    })()
    return()=>{active=false;locationGeneration.current++;clear(location.current);request.current?.abort();request.current=null;clear(community.current);clear(external.current);clear(picked.current);session.current?.map.remove();session.current=null}
  },[opened,attempt,chooseLocation,venueOnly,compact])
  useEffect(()=>{
    const s=session.current;if(!ready||!s||(chooseLocation&&!selectMosque)||venueOnly)return
    clear(community.current)
    if(pins.loading||pins.error)return
    for(const p of pins.data??[]){
      community.current.push(pin(s,{lat:p.latitude,lng:p.longitude},p.title,'K',()=>{if(chooseLocation)selectVenue(s,{lat:p.latitude,lng:p.longitude},{name:p.title,address:[p.location,p.district].filter(Boolean).join(', ')});else setSelected({position:{lat:p.latitude,lng:p.longitude},title:p.title,source:'Kita Melayu',description:[p.location,p.district].filter(Boolean).join(', '),id:p.id})}))
    }
    if(district&&pins.data?.length&&!initialRef.current&&!interacted.current&&!location.current.length){const p=pins.data[0];s.map.setView([p.latitude,p.longitude],11)}
  },[ready,pins.data,pins.loading,pins.error,district,chooseLocation,venueOnly,selectMosque])
  useEffect(()=>{
    const s=session.current;if(!ready||!s)return
    clear(external.current)
    for(const p of osm??[])external.current.push(pin(s,p.position,p.name,'O',()=>{if(chooseLocation)selectVenue(s,p.position,p.name==='Unnamed mosque'?undefined:{name:p.name,address:p.address});else setSelected({position:p.position,title:p.name,source:'OpenStreetMap · not Kita verified',description:p.address,url:p.url})}))
  },[ready,osm,chooseLocation])
  const search=async()=>{
    const s=session.current;if(!s||request.current)return;interacted.current=true
    const b=s.map.getBounds(),controller=new AbortController();request.current=controller
    setSearching(true);setError('');setSelected(null)
    const timer=window.setTimeout(()=>controller.abort(),22000)
    try{
      const results=await discoverOsmMosques({south:b.getSouth(),west:b.getWest(),north:b.getNorth(),east:b.getEast()},controller.signal)
      if(session.current===s)setOsm(results)
    }catch(e){if(session.current===s)setError(controller.signal.aborted?'Public search timed out. Try a smaller area later.':(e as Error).message)}
    finally{clearTimeout(timer);if(request.current===controller)request.current=null;if(session.current===s)setSearching(false)}
  }
  const focus=(p:MosquePin)=>{const s=session.current;if(!s)return;interacted.current=true;s.map.setView([p.latitude,p.longitude],16);if(chooseLocation)selectVenue(s,{lat:p.latitude,lng:p.longitude},{name:p.title,address:[p.location,p.district].filter(Boolean).join(', ')});else setSelected({position:{lat:p.latitude,lng:p.longitude},title:p.title,source:'Kita Melayu',id:p.id,description:p.location??''})}
  return <Card gold className="mt-5 flex flex-col gap-3 p-4">
    {!compact&&<h2 className="font-medium">{chooseLocation?'Choose venue location':venueOnly?'Venue map':'Mosque map'}</h2>}
    <p className="text-xs text-silver">{chooseLocation?'Zoom in and tap the actual venue location.':venueOnly?'Selected venue location.':'Explore approved community pins and public mosque records from OpenStreetMap. The public search is not exhaustive.'}</p>
    {!opened&&!venueOnly&&!initial&&<p className="text-xs text-silver">Opening the map can request your device location to centre the view. You can decline and move it manually. Map tiles reveal the viewed area to the provider.</p>}
    {!opened?<Button type="button" onClick={()=>setOpened(true)}>{chooseLocation?'Choose on map':venueOnly?'View location':'Explore mosques'}</Button>:<>
      <div ref={host} aria-label="Interactive OpenStreetMap mosque map" className={compact?'relative z-0 h-[45dvh] min-h-56 w-full rounded-xl bg-graphite':'relative z-0 h-[420px] w-full rounded-xl bg-graphite sm:h-[520px]'}/>
      {!ready&&!error&&<p className="text-xs text-silver">Loading map…</p>}
      {!ready&&error&&<Button type="button" size="sm" onClick={()=>setAttempt(n=>n+1)}>Retry map</Button>}
      {tileError&&<p role="status" className="text-xs text-silver">Some map tiles could not load. Public tile availability is not guaranteed.</p>}
      {compact&&locating&&<p role="status" className="text-xs text-silver">Finding your location…</p>}
      {compact&&!locating&&locationStatus&&<p role="status" className="text-xs text-silver">{locationStatus}</p>}
      {!venueOnly&&!compact&&<><Button type="button" size="sm" variant="outline" disabled={!ready||locating} onClick={()=>{if(session.current)locate(session.current)}}>{locating?'Locating…':'Centre on my location'}</Button>{locationStatus&&<p role="status" className="text-xs text-silver">{locationStatus}</p>}</>}
      {(!chooseLocation||selectMosque)&&!venueOnly&&<>
        <div className="flex flex-wrap items-center gap-3 text-xs"><span className="text-gold">● K — Kita community pins</span><span className="text-blue-400">● O — OpenStreetMap mosques</span></div>
        <Button type="button" size="sm" disabled={!ready||searching} onClick={()=>void search()}>{searching?'Searching…':'Search mosques in this area'}</Button>
        {osm!==null&&<p className="text-xs text-silver">{osm.length} public results from the last search (up to 300). {chooseLocation?'Tap a mosque marker to select its name and available address. ':''}Zoom in and search again to change area.</p>}
        {selected&&<div className="rounded-xl border border-gunmetal p-3"><p className="text-sm font-medium">{selected.title}</p><p className="text-xs text-silver">{selected.source} · {selected.description}</p>{selected.id&&<Link className="text-sm text-gold" to={'/mosques/'+selected.id}>View Kita mosque record</Link>}<a className="mt-2 block text-sm text-gold underline" href={googleNavigationUrl(selected.position,'')??undefined} target="_blank" rel="noopener noreferrer">Open in Google Maps · Directions</a>{selected.url&&<a className="text-sm text-gold" href={selected.url} target="_blank" rel="noopener noreferrer">OpenStreetMap source record</a>}</div>}
      </>}
      <p className="text-xs text-silver"><a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> · <a className="underline" href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Report a map issue</a></p>
    </>}
    {error&&<p role="alert" className="text-xs text-red-300">{error}</p>}
    {(!chooseLocation||selectMosque)&&!venueOnly&&<>{pins.error&&<p className="text-xs text-silver">Community pins unavailable. <button className="underline" onClick={pins.reload}>Retry</button></p>}
    <p className="text-xs text-silver">{pins.loading?'Loading community pins…':pins.error?'Community pins could not be loaded.':(pins.data?.length??0)+' approved community pins with coordinates (up to 1,000).'}</p>
    {ready&&!pins.loading&&!pins.error&&<div className="max-h-40 overflow-auto">{pins.data?.map(p=><button key={p.id} className="block min-h-10 w-full text-left text-sm text-gold" onClick={()=>focus(p)}>{p.title}</button>)}</div>}</>}
  </Card>
}
