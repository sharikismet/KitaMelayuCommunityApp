import { describe, expect, it } from 'vitest'
import { resolveBackend, LIVE_ORIGIN } from '@/lib/backendConfig'
const key='sb_publishable_fixture'
const staging='https://qa-example.supabase.co'
describe('backend environment isolation',()=>{
  it('defaults offline',()=>expect(resolveBackend({})).toMatchObject({environment:'offline',connected:false,url:'https://kita-offline.invalid'}))
  it('ignores credentials when offline',()=>expect(resolveBackend({environment:'offline',url:LIVE_ORIGIN,key})).toMatchObject({connected:false,key:'offline-placeholder'}))
  it('forces test mode offline',()=>expect(resolveBackend({environment:'production',mode:'test',url:LIVE_ORIGIN,key,releaseApproval:'approved'}).connected).toBe(false))
  it('rejects missing config',()=>expect(resolveBackend({environment:'staging'}).connected).toBe(false))
  it('rejects live project as staging',()=>expect(resolveBackend({environment:'staging',url:LIVE_ORIGIN,key}).connected).toBe(false))
  it('rejects secret keys',()=>expect(resolveBackend({environment:'staging',url:staging,key:'sb_secret_fixture'}).connected).toBe(false))
  it('rejects service role JWTs',()=>expect(resolveBackend({environment:'staging',url:staging,key:'header.'+btoa(JSON.stringify({role:'service_role'}))+'.signature'}).connected).toBe(false))
  it('accepts legacy anon JWTs',()=>expect(resolveBackend({environment:'staging',url:staging,key:'header.'+btoa(JSON.stringify({role:'anon'}))+'.signature'}).connected).toBe(true))
  it('accepts separate staging project',()=>expect(resolveBackend({environment:'staging',url:staging,key})).toMatchObject({connected:true,environment:'staging',storageKey:'km.auth.staging.qa-example.supabase.co'}))
  it('rejects lookalike hosts and non-origin URLs',()=>{
    for(const url of ['https://qa-example.supabase.co.evil.invalid','https://user@qa-example.supabase.co','https://qa-example.supabase.co/rest/v1','http://qa-example.supabase.co']) expect(resolveBackend({environment:'staging',url,key}).connected).toBe(false)
  })
  it('allows local loopback with separate port storage',()=>{
    const a=resolveBackend({environment:'local',url:'http://127.0.0.1:54321',key})
    const b=resolveBackend({environment:'local',url:'http://127.0.0.1:54322',key})
    expect(a.connected).toBe(true);expect(a.storageKey).not.toBe(b.storageKey)
    expect(resolveBackend({environment:'local',url:staging,key}).connected).toBe(false)
  })
  it('Android beta only accepts the verified staging origin',()=>{
    const mode='android-beta',url='https://zbzncfkkqyselzaojqih.supabase.co'
    expect(resolveBackend({environment:'staging',url,key,mode}).connected).toBe(true)
    expect(resolveBackend({environment:'staging',url:staging,key,mode}).connected).toBe(false)
    expect(resolveBackend({environment:'local',url:'http://localhost:54321',key,mode}).connected).toBe(false)
    expect(resolveBackend({environment:'production',url:LIVE_ORIGIN,key,mode,releaseApproval:'approved'}).connected).toBe(false)
    expect(resolveBackend({environment:'offline',url,key,mode}).connected).toBe(false)
  })
  it('rejects production in dev and ordinary build modes',()=>{
    expect(resolveBackend({environment:'production',url:LIVE_ORIGIN,key,mode:'release',dev:true,releaseApproval:'approved'}).connected).toBe(false)
    expect(resolveBackend({environment:'production',url:LIVE_ORIGIN,key,mode:'production',releaseApproval:'approved'}).connected).toBe(false)
    expect(resolveBackend({environment:'production',url:LIVE_ORIGIN,key,mode:'release'}).connected).toBe(false)
  })
  it('requires explicit release config and exact live origin',()=>{
    expect(resolveBackend({environment:'production',url:LIVE_ORIGIN,key,mode:'release',releaseApproval:'approved'}).connected).toBe(true)
    expect(resolveBackend({environment:'production',url:staging,key,mode:'release',releaseApproval:'approved'}).connected).toBe(false)
  })
})
