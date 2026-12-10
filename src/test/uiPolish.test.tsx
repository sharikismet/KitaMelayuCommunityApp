import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Select } from '@/components/ui/FormBits'
import { Chip, Toggle } from '@/components/ui/primitives'
import { ToastProvider, useToast } from '@/components/ui/Toast'

afterEach(cleanup)

describe('shared polished controls',()=>{
  it('connects the supplied field id to the label and validation message',()=>{
    render(<Field id="contact-number" label="Contact number" error="Enter a valid phone number" />)
    const input=screen.getByLabelText('Contact number')
    expect(input.id).toBe('contact-number')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBe('Enter a valid phone number')
  })
  it('describes select errors and preserves its accessible label',()=>{
    render(<Select label="Living status" value="" onChange={vi.fn()} options={['living','deceased']} placeholder="Choose status" error="Select a status"/>)
    const select=screen.getByRole('combobox',{name:'Living status'})
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(select.getAttribute('aria-describedby')!)?.textContent).toBe('Select a status')
  })
  it('keeps chip and toggle interactions from submitting a parent form',()=>{
    const submit=vi.fn((e:React.FormEvent)=>e.preventDefault()),toggle=vi.fn(),chip=vi.fn()
    render(<form onSubmit={submit}><Chip active onClick={chip}>All</Chip><Toggle label="Discoverable" checked={false} onChange={toggle}/></form>)
    const filter=screen.getByRole('button',{name:'All'})
    expect(filter.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(filter);fireEvent.click(screen.getByRole('switch',{name:'Discoverable'}))
    expect(chip).toHaveBeenCalledOnce();expect(toggle).toHaveBeenCalledWith(true);expect(submit).not.toHaveBeenCalled()
  })
  it('exposes the busy state of a loading action',()=>{
    render(<Button loading>Saving</Button>)
    const b=screen.getByRole('button',{name:'Saving'}) as HTMLButtonElement
    expect(b.disabled).toBe(true);expect(b.getAttribute('aria-busy')).toBe('true')
  })
  it('announces feedback without implying every operation succeeded',()=>{
    function Fixture(){const toast=useToast();return <button onClick={()=>toast('Could not save')}>Save</button>}
    render(<ToastProvider><Fixture/></ToastProvider>)
    fireEvent.click(screen.getByRole('button',{name:'Save'}))
    expect(screen.getByText('Could not save').closest('[aria-live="polite"]')).toBeTruthy()
  })
})
