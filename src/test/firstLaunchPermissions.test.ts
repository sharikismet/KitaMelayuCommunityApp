import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {requestFirstLaunchPermissions} from '@/lib/nativeDevice'
beforeEach(()=>localStorage.clear())
afterEach(()=>vi.unstubAllGlobals())
function bridge(notification='prompt',location='prompt',coarse='prompt'){
 const order:string[]=[]
 const push={checkPermissions:vi.fn(async()=>({receive:notification})),requestPermissions:vi.fn(async()=>{order.push('notifications');return {receive:'granted'}})}
 const geo={checkPermissions:vi.fn(async()=>({location,coarseLocation:coarse})),requestPermissions:vi.fn(async()=>{order.push('location');return {location:'granted',coarseLocation:'granted'}}),getCurrentPosition:vi.fn()}
 const local={checkPermissions:vi.fn(async()=>({display:'prompt'})),requestPermissions:vi.fn(async()=>({display:'granted'}))}
 vi.stubGlobal('Capacitor',{isNativePlatform:()=>true,Plugins:{PushNotifications:push,LocalNotifications:local,Geolocation:geo}})
 return {push,geo,local,order}
}
describe('first-launch permissions',()=>{
 it('asks notification then location before sign-in without reading coordinates',async()=>{const {push,geo,local,order}=bridge();await requestFirstLaunchPermissions();expect(order).toEqual(['notifications','location']);expect(push.requestPermissions).toHaveBeenCalledOnce();expect(geo.requestPermissions).toHaveBeenCalledWith({permissions:['location']});expect(geo.getCurrentPosition).not.toHaveBeenCalled();expect(local.requestPermissions).not.toHaveBeenCalled()})
 it('does not repeat prompts, including concurrent mounts',async()=>{const {push,geo}=bridge();await Promise.all([requestFirstLaunchPermissions(),requestFirstLaunchPermissions()]);await requestFirstLaunchPermissions();expect(push.requestPermissions).toHaveBeenCalledOnce();expect(geo.requestPermissions).toHaveBeenCalledOnce()})
 it('respects denied notification and already allowed approximate location',async()=>{const {push,geo}=bridge('denied','prompt','granted');await requestFirstLaunchPermissions();expect(push.requestPermissions).not.toHaveBeenCalled();expect(geo.requestPermissions).not.toHaveBeenCalled()})
 it('continues to location if the notification bridge fails',async()=>{const {push,geo}=bridge();push.requestPermissions.mockRejectedValueOnce(new Error('bridge error'));await requestFirstLaunchPermissions();expect(geo.requestPermissions).toHaveBeenCalledOnce()})
 it('uses the local notification plugin if Firebase is not installed',async()=>{const {geo,local}=bridge();vi.stubGlobal('Capacitor',{isNativePlatform:()=>true,Plugins:{LocalNotifications:local,Geolocation:geo}});await requestFirstLaunchPermissions();expect(local.requestPermissions).toHaveBeenCalledOnce();expect(geo.requestPermissions).toHaveBeenCalledOnce()})
 it('never prompts for web permissions on startup',async()=>{vi.stubGlobal('Capacitor',undefined);await requestFirstLaunchPermissions();expect(localStorage.length).toBe(0)})
})
