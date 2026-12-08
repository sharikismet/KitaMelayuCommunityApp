import {notificationCopy} from '../../supabase/functions/_shared/notificationCopy'
/** Native-only bridge; regular web builds use browser features. */
type Position={coords:{latitude:number;longitude:number;accuracy:number}}
type ListenerHandle={remove():void|Promise<void>}
type BackEvent={canGoBack:boolean}
type PushEvent={value?:string;error?:string}
type NativePlugins={
  PushNotifications?:{
    checkPermissions():Promise<{receive:string}>
    requestPermissions():Promise<{receive:string}>
    addListener(event:'registration'|'registrationError',callback:(event:PushEvent)=>void):ListenerHandle|Promise<ListenerHandle>
    register():Promise<void>
    unregister():Promise<void>
    removeAllDeliveredNotifications():Promise<void>
  }
  LocalNotifications?:{checkPermissions():Promise<{display:string}>;requestPermissions():Promise<{display:string}>;schedule(options:{notifications:{id:number;title:string;body:string}[]}):Promise<unknown>}

  App?:{addListener(event:'backButton',callback:(e:BackEvent)=>void):ListenerHandle|Promise<ListenerHandle>;exitApp?:()=>Promise<void>|void}
  Geolocation?:{checkPermissions():Promise<{location:string;coarseLocation:string}>;requestPermissions(options?:{permissions:('location'|'coarseLocation')[]}):Promise<{location:string;coarseLocation:string}>;getCurrentPosition(options:{enableHighAccuracy:boolean;maximumAge:number;timeout:number}):Promise<Position>}
  Camera?:{getPhoto(options:{source:'CAMERA';resultType:'uri';quality:number;width:number;height:number;saveToGallery:boolean}):Promise<{webPath?:string;format:string}>}
}
export function nativePlugins():NativePlugins|undefined{
  const cap=(window as Window & {Capacitor?:{isNativePlatform?:()=>boolean;Plugins?:NativePlugins}}).Capacitor
  return cap?.isNativePlatform?.()?cap.Plugins:undefined
}
export async function takeNativePhoto(maxSize=1600):Promise<File|null>{
  const camera=nativePlugins()?.Camera
  if(!camera)return null
  const photo=await camera.getPhoto({source:'CAMERA',resultType:'uri',quality:92,width:maxSize,height:maxSize,saveToGallery:false})
  if(!photo.webPath)return null
  const url=new URL(photo.webPath,window.location.origin)
  if(url.origin!==window.location.origin)throw new Error('Unexpected camera path')
  const res=await fetch(url)
  if(!res.ok)throw new Error('Could not read captured photo')
  const blob=await res.blob()
  const type=photo.format==='png'?'image/png':photo.format==='webp'?'image/webp':'image/jpeg'
  return new File([blob],'camera.'+(type==='image/jpeg'?'jpg':type.split('/')[1]),{type})
}

// The injected Android bridge may return a listener handle synchronously,
// whereas the registered JS plugin returns a promise. Neither failure may
// bring down the root router or leave an active stale listener.
export function subscribeNativeBack(onBack:(e:BackEvent)=>void):()=>void{
  let disposed=false
  let handle:Promise<ListenerHandle>|undefined
  try{
    const app=nativePlugins()?.App
    if(typeof app?.addListener!=='function')return ()=>{}
    handle=Promise.resolve(app.addListener('backButton',(event)=>{
      if(!disposed&&event)onBack(event)
    }))
    void handle.catch(()=>{})
  }catch{
    // Native integration unavailable: keep normal web navigation usable.
  }
  return ()=>{
    if(disposed)return
    disposed=true
    void handle?.then(h=>h?.remove?.()).catch(()=>{})
  }
}

export async function enableDeviceNotifications():Promise<boolean>{
 const plugin=nativePlugins()?.LocalNotifications
 if(!plugin)return false
 const permission=await plugin.checkPermissions()
 if(permission.display==='granted')return true
 return (await plugin.requestPermissions()).display==='granted'
}
/** Category-only lock-screen content; never use inbox title/body or names. */
let nextAlertId=100000
export async function showDeviceNotification(kind?:unknown):Promise<void>{
 const plugin=nativePlugins()?.LocalNotifications
 if(!plugin||(await plugin.checkPermissions()).display!=='granted')return
 nextAlertId=nextAlertId>=2147483646?100000:nextAlertId+1
 await plugin.schedule({notifications:[{id:nextAlertId,...notificationCopy(kind)}]})
}

/** Home exits even when browser history contains older screens. Open dialogs take priority. */
export function nativeBackAction(path:string,canGoBack:boolean,index:number,dialogOpen:boolean):'close'|'exit'|'history'|'home'|'login' {
 if(dialogOpen)return 'close'
 if(path==='/'||path==='/auth/login'||path==='/welcome')return 'exit'
 if(canGoBack&&index>0)return 'history'
 return path.startsWith('/auth/')?'login':'home'
}
export async function exitNativeApp():Promise<void>{await nativePlugins()?.App?.exitApp?.()}

export const FIRST_LAUNCH_PERMISSIONS_EVENT='km:first-launch-permissions-complete'
const NOTIFICATION_PROMPT_KEY='km.push.permission-requested'
const LOCATION_PROMPT_KEY='km.location.permission-requested'
let firstLaunchInFlight:Promise<void>|null=null
const needsPrompt=(state:unknown)=>state==='prompt'||state==='prompt-with-rationale'
/** Native foreground permissions only, sequentially, without authentication or location retrieval.
 * Persist the attempted prompts independently, never automatically nag after denial.
 */
export function requestFirstLaunchPermissions():Promise<void>{
 const plugins=nativePlugins()
 if(!plugins)return Promise.resolve()
 if(firstLaunchInFlight)return firstLaunchInFlight
 firstLaunchInFlight=(async()=>{
  try{
   if(localStorage.getItem(NOTIFICATION_PROMPT_KEY)!=='1'){
    const push=plugins.PushNotifications,local=plugins.LocalNotifications
    if(push){
     const permission=await push.checkPermissions()
     if(needsPrompt(permission.receive)){
      localStorage.setItem(NOTIFICATION_PROMPT_KEY,'1')
      await push.requestPermissions()
     }else if(permission.receive==='granted'||permission.receive==='denied')localStorage.setItem(NOTIFICATION_PROMPT_KEY,'1')
    }else if(local){
     const permission=await local.checkPermissions()
     if(needsPrompt(permission.display)){
      localStorage.setItem(NOTIFICATION_PROMPT_KEY,'1')
      await local.requestPermissions()
     }else if(permission.display==='granted'||permission.display==='denied')localStorage.setItem(NOTIFICATION_PROMPT_KEY,'1')
    }
   }
  }catch{/* permission or bridge failure must not block launch */}
  try{
   const geo=plugins.Geolocation
   if(geo&&localStorage.getItem(LOCATION_PROMPT_KEY)!=='1'){
    const permission=await geo.checkPermissions()
    if(permission.location==='granted'||permission.coarseLocation==='granted'||permission.location==='denied'){
     localStorage.setItem(LOCATION_PROMPT_KEY,'1')
    }else if(needsPrompt(permission.location)||needsPrompt(permission.coarseLocation)){
     localStorage.setItem(LOCATION_PROMPT_KEY,'1')
     await geo.requestPermissions({permissions:['location']})
    }
   }
  }catch{/* location remains optional */}
 })().finally(()=>{firstLaunchInFlight=null;window.dispatchEvent(new Event(FIRST_LAUNCH_PERMISSIONS_EVENT))})
 return firstLaunchInFlight
}
