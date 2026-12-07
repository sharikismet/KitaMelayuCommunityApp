import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { mosqueMap, mosqueSearch, mosqueDirections } from '@/lib/mosqueMaps'
import { computeCompatibility } from '@/lib/compatibility'
const mocks=vi.hoisted(()=>({save:vi.fn(),toast:vi.fn()}))
vi.mock('@/services/matrimony',()=>({matrimonyService:{saveAnswers:mocks.save}}))
vi.mock('@/hooks/useMyMatrimony',()=>({useMyMatrimony:()=>({})}))
vi.mock('@/components/GuestGate',()=>({GuestGate:()=>null}))
vi.mock('@/components/ui/Toast',()=>({useToast:()=>mocks.toast}))
vi.mock('@/screens/matches/Gate',()=>({NeedsProfile:()=>null}))
import { QuestionnaireForm } from '@/screens/matches/Questionnaire'

beforeEach(()=>{vi.resetAllMocks();mocks.save.mockImplementation(async (batch:Record<string,unknown>)=>Object.fromEntries(Object.entries(batch).filter(([,v])=>v!==null).map(([k,v])=>[k,typeof v==='string'?v.trim():v])))})
afterEach(cleanup)
describe('mosque maps links',()=>{
  it('searches the selected district using Google Maps',()=>{
    const u=new URL(mosqueSearch('Gampaha','Jumuah'))
    expect(u.origin).toBe('https://www.google.com')
    expect(u.searchParams.get('query')).toBe('Mosques Jumuah Gampaha Sri Lanka')
  })
  it('uses approved map links and rejects unrelated hosts',()=>{
    expect(mosqueMap({title:'Fixture',map_url:'https://maps.app.goo.gl/test'})).toBe('https://maps.app.goo.gl/test')
    const u=new URL(mosqueMap({title:'Fixture',district:'Colombo',map_url:'https://google.com.evil.invalid/maps'}))
    expect(u.origin).toBe('https://www.google.com')
    expect(u.searchParams.get('query')).toBe('Fixture, Colombo, Sri Lanka')
  })
  it('constructs directions without transmitting an origin',()=>{
    const u=new URL(mosqueDirections({title:'Fixture',location:'Main Street',district:'Colombo'}))
    expect(u.pathname).toBe('/maps/dir/')
    expect(u.searchParams.get('destination')).toBe('Fixture, Main Street, Colombo, Sri Lanka')
    expect(u.searchParams.has('origin')).toBe(false)
  })
})
describe('mobile questionnaire interaction',()=>{
  it('keeps multi-select on the same question and auto advances single choices',async()=>{
    render(<QuestionnaireForm initial={{}}/>)
    fireEvent.click(screen.getByRole('button',{name:'Lifelong companionship'}))
    fireEvent.click(screen.getByRole('button',{name:'Building a family'}))
    expect(screen.getByText('Question 1 of 33')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'Continue',exact:true}))
    expect(screen.getByText('Question 2 of 33')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'6–12 months'}))
    expect(screen.getByText('Question 3 of 33')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'Back',exact:true}))
    expect(screen.getByRole('button',{name:'6–12 months'}).getAttribute('aria-pressed')).toBe('true')
    await waitFor(()=>expect(mocks.save).toHaveBeenCalled())
  })
  it('saves private custom interests and permits removal',async()=>{
    const done=vi.fn()
    render(<QuestionnaireForm initial={{}} onDone={done}/>)
    fireEvent.click(screen.getByRole('button',{name:'Interests',exact:true}))
    fireEvent.click(screen.getByRole('button',{name:'Reading',exact:true}))
    fireEvent.click(screen.getByRole('button',{name:/Other \/ add your own answer/}))
    const field=screen.getByLabelText(/Your own answer/)
    fireEvent.change(field,{target:{value:'Pottery, cycling'}})
    fireEvent.click(screen.getByRole('button',{name:'Save and finish later'}))
    await waitFor(()=>expect(done).toHaveBeenCalledOnce())
    expect(mocks.save).toHaveBeenCalledWith({hobbies:['reading'],custom_hobbies:'Pottery, cycling'})
    fireEvent.change(field,{target:{value:''}})
    fireEvent.click(screen.getByRole('button',{name:'Save and finish later'}))
    await waitFor(()=>expect(mocks.save).toHaveBeenCalledWith({custom_hobbies:null}))
  })
  it('does not finish when a save fails',async()=>{
    mocks.save.mockRejectedValue(new Error('Offline'))
    const done=vi.fn()
    render(<QuestionnaireForm initial={{}} onDone={done}/>)
    fireEvent.click(screen.getByRole('button',{name:'Lifelong companionship'}))
    fireEvent.click(screen.getByRole('button',{name:'Save and finish later'}))
    await screen.findByText('Answers have not been saved. Retry before closing.')
    expect(done).not.toHaveBeenCalled()
  })
  it('does not treat private custom notes as scored responses',()=>{
    expect(computeCompatibility({hobbies:['reading'],custom_hobbies:'Pottery'},{hobbies:['reading'],custom_hobbies:'Cycling'})).toEqual(computeCompatibility({hobbies:['reading']},{hobbies:['reading']}))
  })
  it('serializes overlapping patches',async()=>{
    let resolve!:(v:Record<string,unknown>)=>void
    mocks.save.mockImplementationOnce(()=>new Promise(r=>{resolve=r}))
    render(<QuestionnaireForm initial={{}}/>)
    fireEvent.click(screen.getByRole('button',{name:'Lifelong companionship'}))
    fireEvent.click(screen.getByRole('button',{name:'Continue',exact:true}))
    fireEvent.click(screen.getByRole('button',{name:'6–12 months'}))
    expect(mocks.save).toHaveBeenCalledTimes(1)
    await act(async()=>resolve({reasons:['companionship']}))
    await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2))
    expect(mocks.save).toHaveBeenLastCalledWith({timeline:'6_12m'})
  })
})
