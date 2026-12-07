import {validPosition,type Position} from './osmMosques'

export function positionMapUrl(p:Position):string {
  return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.lat.toFixed(6)+','+p.lng.toFixed(6))
}

/** Only parse explicit coordinates from known Google Maps URL formats; never resolve redirects. */
export function mapUrlPosition(value:string|null|undefined):Position|null{
  if(!value)return null
  try{
    const u=new URL(value)
    if(u.protocol!=='https:'||u.username||u.password||u.port||!['www.google.com','google.com','maps.google.com'].includes(u.hostname)||!(u.pathname==='/maps'||u.pathname.startsWith('/maps/')))return null
    const raw=u.searchParams.get('destination')??u.searchParams.get('query')??u.searchParams.get('q')
    const m=raw?.trim().match(/^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/)
    return m?validPosition(Number(m[1]),Number(m[2])):null
  }catch{return null}
}
export function trustedGoogleMapUrl(value:string|null|undefined):string|null{
  if(!value)return null
  try{
    const u=new URL(value)
    if(u.protocol!=='https:'||u.username||u.password||u.port)return null
    if((['www.google.com','google.com','maps.google.com'].includes(u.hostname)&&(u.pathname==='/maps'||u.pathname.startsWith('/maps/')))||u.hostname==='maps.app.goo.gl'||(u.hostname==='goo.gl'&&u.pathname.startsWith('/maps/')))return u.href
  }catch{/* untrusted or invalid link */}
  return null
}
export function googleNavigationUrl(position:Position|null,place:string):string|null{
  const destination=position?position.lat.toFixed(6)+','+position.lng.toFixed(6):place.trim()
  if(!destination)return null
  const existing=trustedGoogleMapUrl(destination)
  if(existing)return existing
  if(/^https?:\/\//i.test(destination))return null
  return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(destination)+'&dir_action=navigate'
}
export function storedPosition(lat:unknown,lng:unknown):Position|null{
  if((typeof lat!=='number'&&typeof lat!=='string')||(typeof lng!=='number'&&typeof lng!=='string')||String(lat).trim()===''||String(lng).trim()==='')return null
  return validPosition(Number(lat),Number(lng))
}
