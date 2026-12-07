import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { Profile } from '@/services/profile'
import type { Role } from '@/services/auth'
import { AppProvider, useApp } from '@/app/AppContext'

const mocks=vi.hoisted(()=>({
  getSession:vi.fn(),getUser:vi.fn(),onAuth:vi.fn(),unsubscribe:vi.fn(),
  profile:vi.fn(),avatar:vi.fn(),roles:vi.fn(),signOut:vi.fn(),clear:vi.fn()
}))
vi.mock('@/lib/supabase',()=>({supabase:{auth:{getSession:mocks.getSession,getUser:mocks.getUser,onAuthStateChange:mocks.onAuth}}}))
vi.mock('@/lib/media',()=>({clearMediaCache:mocks.clear}))
vi.mock('@/services/profile',()=>({profileService:{get:mocks.profile,avatarUrl:mocks.avatar,update:vi.fn()}}))
vi.mock('@/services/auth',()=>({
  authService:{isGuest:()=>localStorage.getItem('km.guest')==='1',continueAsGuest:()=>({kind:'guest'}),signOut:mocks.signOut},
  loadRoles:mocks.roles,
  toSessionUser:(u:User,roles:Role[],name?:string)=>({id:u.id,email:u.email??'',name:name??u.id,emailVerified:true,roles,role:roles.includes('admin')?'admin':'member'})
}))
const user=(id:string)=>({id,email:id+'@example.test',user_metadata:{},app_metadata:{},aud:'authenticated',created_at:''} as User)
const profile=(id:string,avatar=id+'.jpg'):Profile=>({id,full_name:'Member '+id,headline:null,district:null,bio:null,avatar_path:avatar,is_public:true,connection_discoverable:true,show_district:false,locale:'en',created_at:''})
const resultSession=(id:string|null)=>({data:{session:id?{user:user(id)}:null},error:null})
function deferred<T>(){let resolve!:(v:T)=>void;let reject!:(e:Error)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
let emit:(event:string,session:{user:User}|null)=>void
beforeEach(()=>{
  vi.resetAllMocks();localStorage.clear();window.history.replaceState(null,'','/')
  mocks.getSession.mockResolvedValue(resultSession(null))
  mocks.getUser.mockResolvedValue({data:{user:null},error:null})
  mocks.onAuth.mockImplementation(cb=>{emit=cb;return {data:{subscription:{unsubscribe:mocks.unsubscribe}}}})
  mocks.profile.mockImplementation(async(id:string)=>profile(id))
  mocks.roles.mockImplementation(async(id:string)=>id==='a'?['admin']:['member'])
  mocks.avatar.mockImplementation(async(path:string)=>'https://fixture.invalid/'+path)
  mocks.signOut.mockResolvedValue(undefined)
})
afterEach(cleanup)
const mount=()=>renderHook(()=>useApp(),{wrapper:AppProvider})
const event=(e:string,id:string|null)=>act(()=>emit(e,id?{user:user(id)}:null))
describe('account hydration and session isolation',()=>{
  it('rejects a delayed initial session after newer sign-in',async()=>{
    const pending=deferred<ReturnType<typeof resultSession>>();mocks.getSession.mockReturnValue(pending.promise)
    const {result}=mount();event('SIGNED_IN','b')
    await waitFor(()=>expect(result.current.session?.user?.id).toBe('b'))
    await act(async()=>pending.resolve(resultSession('a')))
    expect(result.current.session?.user?.id).toBe('b');expect(result.current.profile?.id).toBe('b')
  })
  it('rejects delayed roles and profile from the previous account',async()=>{
    const p=deferred<Profile>(),roles=deferred<Role[]>()
    mocks.profile.mockImplementation((id:string)=>id==='a'?p.promise:Promise.resolve(profile(id)))
    mocks.roles.mockImplementation((id:string)=>id==='a'?roles.promise:Promise.resolve(['member']))
    const {result}=mount();event('SIGNED_IN','a')
    await waitFor(()=>expect(mocks.profile).toHaveBeenCalledWith('a'))
    event('SIGNED_IN','b');await waitFor(()=>expect(result.current.profile?.id).toBe('b'))
    await act(async()=>{p.resolve(profile('a'));roles.resolve(['admin'])})
    expect(result.current.session?.user?.id).toBe('b');expect(result.current.session?.user?.roles).toEqual(['member'])
  })
  it('clears profile and rejects old avatar on account switch',async()=>{
    const avatar=deferred<string>();mocks.avatar.mockImplementation((path:string)=>path==='a.jpg'?avatar.promise:Promise.resolve('b-avatar'))
    const {result}=mount();event('SIGNED_IN','a')
    await waitFor(()=>expect(result.current.profile?.id).toBe('a'))
    event('SIGNED_IN','b');expect(result.current.profile).toBeNull();expect(result.current.avatarUrl).toBeNull()
    await waitFor(()=>expect(result.current.avatarUrl).toBe('b-avatar'))
    await act(async()=>avatar.resolve('a-avatar'))
    expect(result.current.avatarUrl).toBe('b-avatar');expect(mocks.clear).toHaveBeenCalled()
  })
  it('rejects profile writes and older avatar requests after a new avatar',async()=>{
    const old=deferred<string>();mocks.avatar.mockImplementation((path:string)=>path==='a.jpg'?old.promise:Promise.resolve('new-avatar'))
    const {result}=mount();event('SIGNED_IN','a');await waitFor(()=>expect(result.current.profile?.id).toBe('a'))
    act(()=>result.current.setProfile(profile('b')));expect(result.current.profile?.id).toBe('a')
    act(()=>result.current.setProfile(profile('a','new.jpg')));await waitFor(()=>expect(result.current.avatarUrl).toBe('new-avatar'))
    await act(async()=>old.resolve('old-avatar'));expect(result.current.avatarUrl).toBe('new-avatar')
  })
  it('sign-out event invalidates pending hydration and recovery',async()=>{
    const p=deferred<Profile>();mocks.profile.mockReturnValue(p.promise)
    const {result}=mount();event('PASSWORD_RECOVERY','a')
    await waitFor(()=>expect(mocks.profile).toHaveBeenCalledWith('a'))
    expect(result.current.recovery).toBe(true);event('SIGNED_OUT',null)
    await act(async()=>p.resolve(profile('a')))
    await waitFor(()=>expect(result.current.ready).toBe(true))
    expect(result.current.session).toBeNull();expect(result.current.profile).toBeNull();expect(result.current.recovery).toBe(false)
  })
  it('ignores delayed refreshUser response after another sign-in',async()=>{
    const {result}=mount();event('SIGNED_IN','a');await waitFor(()=>expect(result.current.profile?.id).toBe('a'))
    const p=deferred<{data:{user:User},error:null}>();mocks.getUser.mockReturnValue(p.promise)
    let refreshing!:Promise<void>;act(()=>{refreshing=result.current.refreshSession()})
    event('SIGNED_IN','b');await waitFor(()=>expect(result.current.profile?.id).toBe('b'))
    await act(async()=>{p.resolve({data:{user:user('a')},error:null});await refreshing})
    expect(result.current.profile?.id).toBe('b')
  })
  it('keeps current account on failed sign-out',async()=>{
    const {result}=mount();event('SIGNED_IN','a');await waitFor(()=>expect(result.current.profile?.id).toBe('a'))
    mocks.signOut.mockRejectedValue(new Error('offline'))
    await act(async()=>{await expect(result.current.signOut()).rejects.toThrow('offline')})
    expect(result.current.session?.user?.id).toBe('a')
  })
  it('late sign-out completion cannot clear a newer same-user session',async()=>{
    const {result}=mount();event('SIGNED_IN','a');await waitFor(()=>expect(result.current.profile?.id).toBe('a'))
    const p=deferred<void>();mocks.signOut.mockReturnValue(p.promise)
    let signingOut!:Promise<void>;act(()=>{signingOut=result.current.signOut()})
    event('SIGNED_OUT',null);event('SIGNED_IN','a')
    await waitFor(()=>expect(result.current.profile?.id).toBe('a'))
    await act(async()=>{p.resolve(undefined);await signingOut})
    expect(result.current.session?.user?.id).toBe('a')
  })
  it('unsubscribes and ignores pending hydration after unmount',async()=>{
    const p=deferred<Profile>();mocks.profile.mockReturnValue(p.promise)
    const {unmount}=mount();event('SIGNED_IN','a');await waitFor(()=>expect(mocks.profile).toHaveBeenCalledWith('a'))
    unmount();await act(async()=>p.resolve(profile('a')))
    expect(mocks.unsubscribe).toHaveBeenCalled();expect(mocks.avatar).not.toHaveBeenCalled()
  })
})
