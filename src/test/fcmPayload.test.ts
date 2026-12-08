import {describe,it,expect} from 'vitest'
import {messageFor,outcomeFor,parseAccount} from '../../supabase/functions/push-delivery/fcm'
describe('FCM delivery payload',()=>{
 it('uses fixed category copy and private visibility, no inbox text or arbitrary URL',()=>{
  const p=messageFor('fictional-token','janazah_published')
  expect(p.message.notification.title).toBe('New Janazah announcement')
  expect(p.message.android.notification.visibility).toBe('PRIVATE')
  expect(Object.keys(p.message).sort()).toEqual(['android','notification','token'])
 })
 it('preserves match wording',()=>expect(messageFor('fake','matrimony_accepted').message.notification.title).toBe('New Matrimony match'))
 it('removes only explicit unregistered token errors',()=>{
  expect(outcomeFor(404,{error:{details:[{'@type':'type.googleapis.com/google.firebase.fcm.v1.FcmError',errorCode:'UNREGISTERED'}]}})).toBe('invalid')
  expect(outcomeFor(404,{})).toBe('skip')
  expect(outcomeFor(400,{})).toBe('skip')
  expect(outcomeFor(429,{})).toBe('retry')
  expect(outcomeFor(503,{})).toBe('retry')
 })
 it('rejects wrong project and client config as a server credential',()=>{
  expect(()=>parseAccount(JSON.stringify({project_id:'other',type:'service_account'}),'stage')).toThrow()
  expect(()=>parseAccount(JSON.stringify({project_info:{project_id:'stage'}}),'stage')).toThrow()
 })
})
