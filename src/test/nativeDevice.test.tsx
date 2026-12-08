import { afterEach,describe,expect,it,vi } from 'vitest'
import { subscribeNativeBack } from '@/lib/nativeDevice'
const install=(addListener:unknown)=>vi.stubGlobal('Capacitor',{isNativePlatform:()=>true,Plugins:{App:{addListener}}})
afterEach(()=>vi.unstubAllGlobals())
describe('Android injected bridge back listener',()=>{
 it('accepts a synchronous listener handle without crashing startup',async()=>{
  const remove=vi.fn(),back=vi.fn()
  let emit:(e:{canGoBack:boolean})=>void=()=>{}
  install(vi.fn((_name:string,cb:typeof emit)=>{emit=cb;return {remove}}))
  const dispose=subscribeNativeBack(back)
  emit({canGoBack:true});expect(back).toHaveBeenCalledTimes(1)
  dispose();dispose();emit({canGoBack:true});await Promise.resolve()
  expect(back).toHaveBeenCalledTimes(1);expect(remove).toHaveBeenCalledTimes(1)
 })
 it('removes an asynchronous handle resolved after unmount',async()=>{
  const remove=vi.fn(),back=vi.fn()
  let resolve!:(h:{remove:()=>void})=>void
  let emit:(e:{canGoBack:boolean})=>void=()=>{}
  install((_name:string,cb:typeof emit)=>{emit=cb;return new Promise<{remove:()=>void}>(r=>{resolve=r})})
  const dispose=subscribeNativeBack(back);dispose();emit({canGoBack:true})
  resolve({remove});await Promise.resolve()
  expect(back).not.toHaveBeenCalled();expect(remove).toHaveBeenCalledOnce()
 })
 it('does not crash when plugin registration throws',()=>{install(()=>{throw Error('unavailable')});expect(()=>subscribeNativeBack(()=>{})()).not.toThrow()})
 it('does not crash when plugin registration rejects',async()=>{install(()=>Promise.reject(Error('unavailable')));const dispose=subscribeNativeBack(()=>{});dispose();await Promise.resolve()})
 it('does nothing in a web browser without a bridge',()=>{vi.stubGlobal('Capacitor',undefined);expect(()=>subscribeNativeBack(()=>{})()).not.toThrow()})
})
