import {describe,it,expect} from 'vitest'
import {notificationCopy} from '../../supabase/functions/_shared/notificationCopy'
describe('category-only notification copy',()=>{
 it('distinguishes published Janazah from moderation and corrections',()=>{
  expect(notificationCopy('janazah_published').title).toBe('New Janazah announcement')
  expect(notificationCopy('janazah_moderation').title).toBe('Janazah awaiting review')
  expect(notificationCopy('janazah_cancelled').title).toBe('Janazah announcement update')
 })
 it('distinguishes actual matches, interest and review',()=>{
  expect(notificationCopy('matrimony_match').title).toBe('New Matrimony match')
  expect(notificationCopy('matrimony_accepted').title).toBe('New Matrimony match')
  expect(notificationCopy('matrimony_interest').title).toBe('New Matrimony interest')
  expect(notificationCopy('matrimony_staff_verification').title).toBe('Verification awaiting approval')
 })
 it('distinguishes messages, events and connection requests',()=>{
  expect(notificationCopy('matrimony_message').title).toBe('New message activity')
  expect(notificationCopy('event_reminder').title).toBe('Upcoming event reminder')
  expect(notificationCopy('event_cancelled').title).toBe('Event cancelled')
  expect(notificationCopy('connection_request').title).toBe('New connection request')
 })
 it('does not reflect unknown, arbitrary or private content',()=>{
  for(const value of ['private-name-and-message','janazah_published Alice','__proto__',null,undefined,{title:'private'}]){
   expect(notificationCopy(value)).toEqual({title:'Kita Melayu notification',body:'Open Kita Melayu to view your notifications.'})
  }
 })
})
