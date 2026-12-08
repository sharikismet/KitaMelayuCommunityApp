import {nativePlugins} from './nativeDevice'
import {supabase} from './supabase'
const INSTALLATION_KEY='km.push.installation'
let busy=false
let epoch=0
let logoutPaused=false
const PROMPT_KEY='km.push.permission-requested'
const REFRESH_MS=7*24*60*60*1000
let lastSuccess:{uid:string;at:number}|null=null
let cancelWait:(()=>void)|undefined
function installation(create=false):string|null{
 const existing=localStorage.getItem(INSTALLATION_KEY)
 if(existing&&/^[0-9a-f-]{36}$/i.test(existing))return existing
 if(!create)return null
 const id=crypto.randomUUID()
 localStorage.setItem(INSTALLATION_KEY,id)
 return id
}
async function assertUser(uid:string){
 const {data,error}=await supabase.auth.getSession()
 if(error||data.session?.user.id!==uid)throw new Error('Account changed. Sign in again.')
}
export async function pushRegistrationStatus(uid:string):Promise<boolean>{
 const id=installation()
 if(!id||!nativePlugins()?.PushNotifications)return false
 const {data,error}=await supabase.rpc('my_push_device_registered',{_expected_user:uid,_installation:id})
 if(error)throw new Error('Device registration status unavailable.')
 return data===true
}
/** One explicit registration operation; no token is persisted in web storage or displayed. */
export async function registerPushDevice(uid:string,allowPrompt=true):Promise<void>{
 const plugin=nativePlugins()?.PushNotifications
 if(!plugin||busy||logoutPaused)throw new Error('Device registration is unavailable or already in progress.')
 busy=true
 const ticket=++epoch
 const handles:{remove():void|Promise<void>}[]=[]
 let timer:ReturnType<typeof setTimeout>|undefined
 try{
  await assertUser(uid)
  let permission=await plugin.checkPermissions()
  if(allowPrompt&&(permission.receive==='prompt'||permission.receive==='prompt-with-rationale')){
   if(ticket!==epoch)throw new Error('Registration cancelled.')
   localStorage.setItem(PROMPT_KEY,'1')
   permission=await plugin.requestPermissions()
  }
  if(permission.receive!=='granted')throw new Error('Notification permission is not granted.')
  if(ticket!==epoch)throw new Error('Registration cancelled.')
  await assertUser(uid)
  if(ticket!==epoch)throw new Error('Registration cancelled.')
  const id=installation(true)!
  let resolveToken!:(s:string)=>void,rejectToken!:(e:Error)=>void
  const tokenPromise=new Promise<string>((resolve,reject)=>{resolveToken=resolve;rejectToken=reject})
  void tokenPromise.catch(()=>{})
  cancelWait=()=>rejectToken(new Error('Registration cancelled.'))
  handles.push(await Promise.resolve(plugin.addListener('registration',e=>{
   if(ticket===epoch&&typeof e?.value==='string'&&e.value.length>=20&&e.value.length<=4096)resolveToken(e.value)
  })))
  handles.push(await Promise.resolve(plugin.addListener('registrationError',()=>rejectToken(new Error('Firebase registration failed.')))))
  if(ticket!==epoch)throw new Error('Registration cancelled.')
  timer=setTimeout(()=>rejectToken(new Error('Device registration timed out. Try again.')),20000)
  const token=await Promise.all([tokenPromise,plugin.register()]).then(([value])=>value)
  if(ticket!==epoch)throw new Error('Registration cancelled.')
  await assertUser(uid)
  if(ticket!==epoch)throw new Error('Registration cancelled.')
  const {data,error}=await supabase.rpc('register_my_push_device',{_expected_user:uid,_installation:id,_token:token})
  if(error||data!==true)throw new Error('Could not save device registration. Check your connection and try again.')
  if(ticket!==epoch)throw new Error('Registration cancelled.')
 }finally{
  cancelWait=undefined
  if(timer)clearTimeout(timer)
  await Promise.allSettled(handles.map(async h=>h?.remove?.()))
  busy=false
 }
}
export async function disablePushDevice(uid:string):Promise<void>{
 const plugin=nativePlugins()?.PushNotifications
 if(!plugin||busy)throw new Error('Device registration is unavailable or already in progress.')
 busy=true
 ++epoch
 try{
  await assertUser(uid)
  const id=installation()
  if(id){
   const {error}=await supabase.rpc('revoke_my_push_device',{_expected_user:uid,_installation:id})
   if(error)throw new Error('Could not revoke device registration. Try again.')
  }
  await plugin.unregister()
  await plugin.removeAllDeliveredNotifications().catch(()=>{})
 }finally{busy=false}
}
/** Start/resume registration silently; prompt once per installation when needed.
 * Registration remains server-only until delivery is explicitly enabled.
 */
export async function syncPushForAccount(uid:string):Promise<void>{
 const plugin=nativePlugins()?.PushNotifications
 if(!plugin||busy||logoutPaused)return
 const permission=await plugin.checkPermissions()
 if(logoutPaused||busy)return
 if(permission.receive==='denied'){
  lastSuccess=null
  if(installation())await disablePushDevice(uid).catch(()=>{})
  return
 }
 const prompt=(permission.receive==='prompt'||permission.receive==='prompt-with-rationale')&&localStorage.getItem(PROMPT_KEY)!=='1'
 if(permission.receive!=='granted'&&!prompt)return
 if(lastSuccess?.uid===uid&&Date.now()-lastSuccess.at<REFRESH_MS)return
 await registerPushDevice(uid,prompt)
 lastSuccess={uid,at:Date.now()}
}
export function cancelPushRegistration():void{
 ++epoch
 cancelWait?.()
 lastSuccess=null
}
/** Pause new syncs during logout; invalidate native token and best-effort revoke
 * the existing server registration before Auth signout. Server session cascade
 * is the additional guard. No delivery is enabled at this stage.
 */
export async function stopNativePushForLogout():Promise<void>{
 logoutPaused=true
 cancelPushRegistration()
 const plugin=nativePlugins()?.PushNotifications
 if(!plugin)return
 try{
  const {data}=await supabase.auth.getSession()
  const uid=data.session?.user.id,id=installation()
  if(uid&&id)await supabase.rpc('revoke_my_push_device',{_expected_user:uid,_installation:id})
 }catch{}
 try{await plugin.unregister()}finally{await plugin.removeAllDeliveredNotifications().catch(()=>{})}
}
export function resumePushAfterLogout():void{logoutPaused=false}
