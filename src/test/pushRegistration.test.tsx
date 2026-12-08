import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest'
const mocks=vi.hoisted(()=>({rpc:vi.fn(),getSession:vi.fn()}))
vi.mock('@/lib/supabase',()=>({supabase:{rpc:mocks.rpc,auth:{getSession:mocks.getSession}}}))
import {registerPushDevice,disablePushDevice,pushRegistrationStatus,syncPushForAccount,cancelPushRegistration} from '@/lib/pushRegistration'
const uid='fictional-user'
const token='fictional-push-token-for-testing-1234'
function bridge(permission='granted'){
 const listeners=new Map<string,(e:{value:string})=>void>()
 const remove=vi.fn()
 const plugin={checkPermissions:vi.fn(async()=>({receive:permission})),requestPermissions:vi.fn(async()=>({receive:permission})),addListener:vi.fn((event:string,fn:(e:{value:string})=>void)=>{listeners.set(event,fn);return {remove}}),register:vi.fn(async()=>listeners.get('registration')?.({value:token})),unregister:vi.fn(async()=>{}),removeAllDeliveredNotifications:vi.fn(async()=>{})}
 vi.stubGlobal('Capacitor',{isNativePlatform:()=>true,Plugins:{PushNotifications:plugin}})
 return {plugin,remove}
}
beforeEach(()=>{cancelPushRegistration();localStorage.clear();mocks.rpc.mockReset();mocks.rpc.mockResolvedValue({data:true,error:null});mocks.getSession.mockReset();mocks.getSession.mockResolvedValue({data:{session:{user:{id:uid}}},error:null})})
afterEach(()=>vi.unstubAllGlobals())
describe('native push registration',()=>{
 it('registers a token only under the expected account and removes listeners',async()=>{const {remove}=bridge();await registerPushDevice(uid);expect(mocks.rpc).toHaveBeenCalledWith('register_my_push_device',expect.objectContaining({_expected_user:uid,_token:token}));expect(remove).toHaveBeenCalledTimes(2);expect(JSON.stringify(localStorage)).not.toContain(token);expect(await pushRegistrationStatus(uid)).toBe(true)})
 it('does not send a token when permission is denied',async()=>{bridge('denied');await expect(registerPushDevice(uid)).rejects.toThrow('permission');expect(mocks.rpc).not.toHaveBeenCalled()})
 it('rejects a mismatched account before native registration',async()=>{const {plugin}=bridge();await expect(registerPushDevice('other')).rejects.toThrow('Account changed');expect(plugin.register).not.toHaveBeenCalled();expect(mocks.rpc).not.toHaveBeenCalled()})
 it('revokes the current device then unregisters native push',async()=>{const {plugin}=bridge();await registerPushDevice(uid);await disablePushDevice(uid);expect(mocks.rpc).toHaveBeenCalledWith('revoke_my_push_device',expect.objectContaining({_expected_user:uid}));expect(plugin.unregister).toHaveBeenCalledOnce()})
 it('automatically registers permitted device and throttles duplicate refreshes',async()=>{const {plugin}=bridge();await syncPushForAccount(uid);await syncPushForAccount(uid);expect(plugin.register).toHaveBeenCalledOnce();expect(plugin.requestPermissions).not.toHaveBeenCalled()})
 it('silent account sync does not request permission or register before approval',async()=>{const {plugin}=bridge('prompt');await syncPushForAccount(uid);await syncPushForAccount(uid);expect(plugin.requestPermissions).not.toHaveBeenCalled();expect(plugin.register).not.toHaveBeenCalled();expect(mocks.rpc).not.toHaveBeenCalled()})
})
