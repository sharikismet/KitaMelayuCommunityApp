/** Native-only bridge; regular web builds use browser features. */
type Position={coords:{latitude:number;longitude:number;accuracy:number}}
type NativePlugins={
  App?:{addListener(event:'backButton',callback:(e:{canGoBack:boolean})=>void):Promise<{remove():Promise<void>}>}
  Geolocation?:{getCurrentPosition(options:{enableHighAccuracy:boolean;maximumAge:number;timeout:number}):Promise<Position>}
  Camera?:{getPhoto(options:{source:'CAMERA';resultType:'uri';quality:number;width:number;height:number;saveToGallery:boolean}):Promise<{webPath?:string;format:string}>}
}
export function nativePlugins():NativePlugins|undefined{
  const cap=(window as Window & {Capacitor?:{isNativePlatform?:()=>boolean;Plugins?:NativePlugins}}).Capacitor
  return cap?.isNativePlatform?.()?cap.Plugins:undefined
}
export async function takeNativePhoto():Promise<File|null>{
  const camera=nativePlugins()?.Camera
  if(!camera)return null
  const photo=await camera.getPhoto({source:'CAMERA',resultType:'uri',quality:88,width:1600,height:1600,saveToGallery:false})
  if(!photo.webPath)return null
  const url=new URL(photo.webPath,window.location.origin)
  if(url.origin!==window.location.origin)throw new Error('Unexpected camera path')
  const res=await fetch(url)
  if(!res.ok)throw new Error('Could not read captured photo')
  const blob=await res.blob()
  const type=photo.format==='png'?'image/png':photo.format==='webp'?'image/webp':'image/jpeg'
  return new File([blob],'camera.'+(type==='image/jpeg'?'jpg':type.split('/')[1]),{type})
}
