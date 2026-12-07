import { useEffect,useRef,useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { communityServices,type MosquePin } from '@/services/communityServices'

import {validPosition,type Position} from '@/lib/osmMosques'
type MapsPosition=Position|{lat:()=>number;lng:()=>number}
function position(p:MapsPosition|undefined|null){if(!p)return null;return validPosition(typeof p.lat==='function'?p.lat():p.lat,typeof p.lng==='function'?p.lng():p.lng)}
type MapHandle={getCenter:()=>MapsPosition|undefined;addListener:(event:string,fn:(e:{latLng?:MapsPosition})=>void)=>{remove:()=>void};getZoom:()=>number|undefined;setCenter:(p:Position)=>void;setZoom:(z:number)=>void}
type Marker={map:MapHandle|null;position?:MapsPosition;addListener:(event:string,fn:()=>void)=>{remove:()=>void};addEventListener:(name:string,fn:()=>void)=>void;append:(node:HTMLElement)=>void;remove:()=>void}
type Place={displayName?:string;location?:Position;formattedAddress?:string}
type SDK={importLibrary:(name:string)=>Promise<unknown>}
type MarkerConstructor=new(options:Record<string,unknown>)=>Marker
type PinConstructor=new(options:Record<string,unknown>)=>HTMLElement
type MapSession={sdk:SDK;map:MapHandle;Marker:MarkerConstructor;Pin:PinConstructor}
const key=String(import.meta.env.VITE_GOOGLE_MAPS_PUBLIC_KEY??'').trim()
const mapId=String(import.meta.env.VITE_GOOGLE_MAPS_MAP_ID??'').trim()
export const googleMapConfigured=import.meta.env.VITE_GOOGLE_MAPS_ENABLED==='true'&&!!key&&!!mapId&&import.meta.env.VITE_KITA_ENV==='staging'
let sdkPromise:Promise<SDK>|undefined
function loadSDK(){
  if(!googleMapConfigured)return Promise.reject(new Error('Google Maps is not configured for this staging build.'))
  if(!sdkPromise)sdkPromise=new Promise<SDK>((resolve,reject)=>{
    const w=window as unknown as {google?:{maps?:SDK};kitaMosqueMapsReady?:()=>void;gm_authFailure?:()=>void}
    if(w.google?.maps?.importLibrary){resolve(w.google.maps);return}
    const script=document.createElement('script')
    const fail=()=>{delete w.kitaMosqueMapsReady;script.remove();sdkPromise=undefined;reject(new Error('Google Maps could not load. Check the restricted key and billing settings.'))}
    const timer=window.setTimeout(fail,20000)
    w.kitaMosqueMapsReady=()=>{clearTimeout(timer);delete w.kitaMosqueMapsReady;if(w.google?.maps?.importLibrary)resolve(w.google.maps);else fail()}
    script.onerror=()=>{clearTimeout(timer);fail()}
    script.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(key)+'&v=weekly&loading=async&callback=kitaMosqueMapsReady'
    script.async=true
    document.head.append(script)
  })
  return sdkPromise
}
const clear=(arr:Marker[])=>{for(const m of arr){m.map=null;m.remove()}arr.length=0}
type Selected={title:string;source:string;description?:string;id?:string}
export function GoogleMosqueMap({district='',initial,chooseLocation=false,venueOnly=false,onPick}:{district?:string;initial?:Position|null;chooseLocation?:boolean;venueOnly?:boolean;onPick?:(p:Position)=>void}){
  const pins=useAsync(()=>chooseLocation||venueOnly?Promise.resolve([] as MosquePin[]):communityServices.mosquePins(district),[district,chooseLocation,venueOnly])
  const [opened,setOpened]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState(''),[searching,setSearching]=useState(false),[count,setCount]=useState<number|null>(null),[selected,setSelected]=useState<Selected|null>(null)
  const host=useRef<HTMLDivElement>(null),session=useRef<MapSession|null>(null),community=useRef<Marker[]>([]),google=useRef<Marker[]>([]),busy=useRef(false),lastSearch=useRef(0)
  const picked=useRef<Marker[]>([]),pickRef=useRef(onPick),initialRef=useRef(initial)
  pickRef.current=onPick;initialRef.current=initial
  useEffect(()=>{
    if(!opened||!host.current)return
    let active=true;setReady(false);setError('')
    const el=host.current
    void (async()=>{
      try{
        const sdk=await loadSDK()
        const [maps,marker]=await Promise.all([sdk.importLibrary('maps'),sdk.importLibrary('marker')])
        if(!active)return
        const {Map}=maps as {Map:new(el:HTMLElement,options:Record<string,unknown>)=>MapHandle}
        const {AdvancedMarkerElement:Marker,PinElement:Pin}=marker as {AdvancedMarkerElement:MarkerConstructor;PinElement:PinConstructor}
        const map=new Map(el,{center:initialRef.current??{lat:7.8731,lng:80.7718},zoom:initialRef.current?16:7,mapId,streetViewControl:false,mapTypeControl:false,fullscreenControl:false})
        session.current={sdk,map,Marker,Pin}
        const put=(p:Position)=>{
          clear(picked.current)
          const m=new Marker({map,position:p,title:'Selected venue location',gmpDraggable:chooseLocation,gmpClickable:chooseLocation})
          m.append(new Pin({background:'#C9AA73',borderColor:'#765e34',glyphColor:'#161616',glyphText:'•'}))
          if(chooseLocation){
            const moved=()=>{const next=position(m.position);if(next)pickRef.current?.(next)}
            m.addListener('dragend',moved)
          }
          picked.current.push(m)
        }
        if(initialRef.current)put(initialRef.current)
        if(chooseLocation)map.addListener('click',e=>{const p=position(e.latLng);if(p){put(p);pickRef.current?.(p)}})
        setReady(true)
      }catch(e){if(active)setError((e as Error).message)}
    })()
    return()=>{active=false;clear(community.current);clear(google.current);clear(picked.current);session.current=null;el.replaceChildren()}
  },[opened,chooseLocation])
  useEffect(()=>{
    const s=session.current;if(!ready||!s||chooseLocation||venueOnly)return
    clear(community.current);setSelected(null)
    if(pins.loading||pins.error)return
    for(const p of pins.data??[]){
      const marker=new s.Marker({map:s.map,position:{lat:p.latitude,lng:p.longitude},title:p.title,gmpClickable:true})
      marker.append(new s.Pin({background:'#C9AA73',borderColor:'#765e34',glyphColor:'#161616',glyphText:'K'}))
      marker.addEventListener('gmp-click',()=>setSelected({title:p.title,source:'Kita Melayu',description:[p.location,p.district].filter(Boolean).join(', '),id:p.id}))
      community.current.push(marker)
    }
    if(district&&pins.data?.length&&!initialRef.current){const p=pins.data[0];s.map.setCenter({lat:p.latitude,lng:p.longitude});s.map.setZoom(11)}
  },[ready,pins.data,pins.loading,pins.error,district,chooseLocation,venueOnly])
  const search=async()=>{
    const s=session.current;if(!s||busy.current||Date.now()-lastSearch.current<3000)return
    const center=s.map.getCenter();if(!center)return
    busy.current=true;lastSearch.current=Date.now();setSearching(true);setError('')
    try{
      const {Place}=await s.sdk.importLibrary('places') as {Place:{searchNearby:(request:Record<string,unknown>)=>Promise<{places:Place[]}>}}
      const {places}=await Place.searchNearby({fields:['displayName','location','formattedAddress'],locationRestriction:{center,radius:Math.min(50000,Math.max(1000,50000/2**Math.max(0,(s.map.getZoom()??7)-9)))},includedTypes:['mosque'],maxResultCount:20})
      if(session.current!==s)return
      clear(google.current);setSelected(null)
      for(const p of places){
        if(!p.location)continue
        const m=new s.Marker({map:s.map,position:p.location,title:p.displayName??'Mosque',gmpClickable:true})
        m.append(new s.Pin({background:'#3677c5',borderColor:'#19487e',glyphColor:'#fff',glyphText:'G'}))
        m.addEventListener('gmp-click',()=>setSelected({title:p.displayName??'Mosque',source:'Google Maps',description:p.formattedAddress}))
        google.current.push(m)
      }
      setCount(google.current.length)
    }catch(e){if(session.current===s)setError((e as Error).message)}finally{busy.current=false;if(session.current===s)setSearching(false)}
  }
  const focus=(p:MosquePin)=>{const s=session.current;if(!s)return;s.map.setCenter({lat:p.latitude,lng:p.longitude});s.map.setZoom(16);setSelected({title:p.title,source:'Kita Melayu',id:p.id,description:p.location??''})}
  return <Card gold className="mt-5 flex flex-col gap-3 p-4">
    <h2 className="font-medium">{chooseLocation?'Choose venue location':venueOnly?'Venue map':'Mosque map'}</h2>
    <p className="text-xs text-silver">{chooseLocation?'Tap the venue on the map or drag the pin to adjust it.':venueOnly?'Confirmed venue pin.':'Community pins are independently submitted and approved. Google results are not verified by Kita Melayu.'}</p>
    {!googleMapConfigured?<p role="status" className="text-xs text-silver">In-app Google Maps is not configured. No Google API requests are made. Community directory and optional external maps remain available.</p>:!opened?<Button type="button" onClick={()=>setOpened(true)}>{chooseLocation?'Choose on map':venueOnly?'View location':'Explore mosques'}</Button>:<>
      <div ref={host} aria-label="Interactive mosque map" className="h-[420px] w-full rounded-xl bg-graphite sm:h-[520px]"/>
      {!chooseLocation&&!venueOnly&&<><div className="flex flex-wrap items-center gap-3 text-xs"><span className="text-gold">● Kita community pins</span><span className="text-blue-400">● Google Maps results</span></div>
      <Button type="button" size="sm" disabled={!ready||searching} onClick={()=>void search()}>{searching?'Searching…':'Search Google mosques near map centre'}</Button>
      {count!==null&&<p className="text-xs text-silver">{count} Google results, up to 20 per search. Pan or zoom and search again.</p>}
      {selected&&<div className="rounded-xl border border-gunmetal p-3"><p className="text-sm font-medium">{selected.title}</p><p className="text-xs text-silver">{selected.source} · {selected.description}</p>{selected.id&&<Link className="text-sm text-gold" to={'/mosques/'+selected.id}>View Kita mosque record</Link>}</div>}
      </>}
    </>}
    {error&&<p role="alert" className="text-xs text-red-300">{error}</p>}
    {!chooseLocation&&!venueOnly&&<>{pins.error&&<p className="text-xs text-silver">Community pins unavailable. <button className="underline" onClick={pins.reload}>Retry</button></p>}
    <p className="text-xs text-silver">{pins.loading?'Loading community pins…':(pins.error?'Community pins could not be loaded.':(pins.data?.length??0)+' approved community pins with coordinates (up to 1,000).')}</p>
    {ready&&!pins.loading&&!pins.error&&<div className="max-h-40 overflow-auto">{pins.data?.map(p=><button key={p.id} className="block min-h-10 w-full text-left text-sm text-gold" onClick={()=>focus(p)}>{p.title}</button>)}</div>}</>}
  </Card>
}
