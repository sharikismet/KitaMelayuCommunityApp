import { afterEach,describe,expect,it,vi } from 'vitest'
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react'
import type { MyMatrimonyProfile } from '@/services/matrimony'
const save=vi.hoisted(()=>vi.fn(async (_p:Partial<MyMatrimonyProfile>)=>{}))
vi.mock('@/services/matrimony',()=>({matrimonyService:{saveProfile:save}}))
vi.mock('@/components/ui/Toast',()=>({useToast:()=>()=>{}}))
vi.mock('@/hooks/useMyMatrimony',()=>({useMyMatrimony:()=>({})}))
vi.mock('@/components/GuestGate',()=>({GuestGate:()=>null}))
vi.mock('@/screens/matches/Gate',()=>({NeedsProfile:()=>null}))
vi.mock('@/screens/matches/shared',()=>({OptionPill:()=>null}))
import { ProfileForm } from '@/screens/matches/ProfileForm'
const profile:MyMatrimonyProfile={user_id:'fictional-user',status:'draft',consent_at:'2026-01-01',height_cm:null,education:null,occupation:null,shared_sections:['interests'],answers:{},preferences:{},is_visible:false,allow_ancestor_check:false,identity_method:null,adult_verified_at:null,review_note:null,submitted_at:null,reviewed_at:null,approved_at:null,suspended_at:null,suspension_reason:null,activated_at:null,public_id:'fictional',first_name:'Amira',date_of_birth:'1996-01-01',gender:'female',country:'Sri Lanka',district:'Colombo',marital_status:'never_married',languages:[],identity_status:'unverified',review_status:'draft',about:'',intentions:''}
afterEach(()=>{cleanup();save.mockClear();vi.restoreAllMocks()})
describe('Matrimony three-step profile',()=>{
 it('does not save until About Me is explicitly saved, retaining work and text',async()=>{
  vi.spyOn(window,'scrollTo').mockImplementation(()=>{})
  const done=vi.fn()
  const view=render(<ProfileForm profile={profile} onSaved={done} submitLabel="Save and continue"/>)
  fireEvent.click(screen.getByRole('button',{name:'Continue'}))
  fireEvent.change(screen.getByLabelText('Occupation (optional)'),{target:{value:'Student'}})
  fireEvent.click(screen.getByRole('button',{name:'Continue'}))
  expect(screen.getByLabelText('About me')).toBeTruthy()
  expect(save).not.toHaveBeenCalled()
  fireEvent.submit(view.container.querySelector('form')!)
  expect(save).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('About me'),{target:{value:'Fictional member biography'}})
  fireEvent.change(screen.getByLabelText('Marriage intentions'),{target:{value:'Fictional intentions'}})
  fireEvent.click(screen.getByRole('button',{name:'Back'}))
  expect((screen.getByLabelText('Occupation (optional)') as HTMLInputElement).value).toBe('Student')
  fireEvent.click(screen.getByRole('button',{name:'Continue'}))
  expect((screen.getByLabelText('About me') as HTMLTextAreaElement).value).toBe('Fictional member biography')
  fireEvent.click(screen.getByRole('button',{name:'Save and continue'}))
  await waitFor(()=>expect(done).toHaveBeenCalledTimes(1))
  expect(save).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledWith(expect.objectContaining({occupation:'Student',about:'Fictional member biography',intentions:'Fictional intentions'}))
 })
})
