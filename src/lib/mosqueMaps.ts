/** Official Google Maps URL format. No API key, geolocation or private member data. */
export function googleMapsSearch(query: string): string {
  return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(query.trim())
}
export function mosqueSearch(district='',query=''):string {
  return googleMapsSearch(['Mosques',query.trim(),district.trim(),'Sri Lanka'].filter(Boolean).join(' '))
}
export function mosqueMap(entry:{title:string;location?:string|null;district?:string|null;map_url?:string|null;website?:string|null}):string {
  // Support approved Google Maps links, including older entries which used website.
  for(const value of [entry.map_url,entry.website]){
    if(!value)continue
    try{
      const u=new URL(value)
      if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(
        (['www.google.com','google.com','maps.google.com'].includes(u.hostname)&&(u.pathname==='/maps'||u.pathname.startsWith('/maps/')))||
        u.hostname==='maps.app.goo.gl'||
        (u.hostname==='goo.gl'&&u.pathname.startsWith('/maps/'))
      ))return u.href
    }catch{/* fall back to the listing's public address */}
  }
  return googleMapsSearch([entry.title,entry.location,entry.district,'Sri Lanka'].filter(Boolean).join(', '))
}
export function mosqueDirections(entry:{title:string;location?:string|null;district?:string|null}):string {
  return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent([entry.title,entry.location,entry.district,'Sri Lanka'].filter(Boolean).join(', '))
}
