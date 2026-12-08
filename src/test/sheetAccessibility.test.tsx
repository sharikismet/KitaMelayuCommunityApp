import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Sheet, dismissTopSheet } from '@/components/ui/Sheet'
afterEach(cleanup)
function Example(){
  const [open,setOpen]=useState(false)
  const [nested,setNested]=useState(false)
  return <>
    <button onClick={()=>setOpen(true)}>Open form</button>
    <Sheet open={open} onClose={()=>setOpen(false)} title="Edit family member">
      <label>Given name<input/></label>
      <button onClick={()=>setNested(true)}>Open details</button>
      <Sheet open={nested} onClose={()=>setNested(false)} title="Details"><button>Done</button></Sheet>
    </Sheet>
  </>
}
describe('accessible bottom sheets',()=>{
  it('portals the panel outside animated or clipped page containers',()=>{const view=render(<div style={{transform:'translate3d(0,0,0)',overflow:'hidden'}}><Sheet open title="Confirm" onClose={vi.fn()}><button>Accept introduction</button></Sheet></div>);const panel=screen.getByRole('dialog',{name:'Confirm'});expect(view.container.contains(panel)).toBe(false);expect(panel.parentElement?.parentElement).toBe(document.body);expect(within(panel).getByRole('button',{name:'Accept introduction'})).toBeTruthy()})
  it('native back closes top sheet via its close action',()=>{render(<Example/>);fireEvent.click(screen.getByRole('button',{name:'Open form'}));act(()=>{expect(dismissTopSheet()).toBe(true)});expect(screen.queryByRole('dialog')).toBeNull();expect(dismissTopSheet()).toBe(false)})
  it('moves focus into the dialog, wraps tab focus and restores trigger on Escape',()=>{
    render(<Example/>)
    const trigger=screen.getByRole('button',{name:'Open form'})
    trigger.focus()
    fireEvent.click(trigger)
    const panel=screen.getByRole('dialog',{name:'Edit family member'})
    const close=within(panel).getByRole('button',{name:'Close dialog'})
    expect(document.activeElement).toBe(close)
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.keyDown(close,{key:'Tab',shiftKey:true})
    expect(document.activeElement).toBe(within(panel).getByRole('button',{name:'Open details'}))
    fireEvent.keyDown(document.activeElement!,{key:'Tab'})
    expect(document.activeElement).toBe(close)
    fireEvent.keyDown(close,{key:'Escape'})
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    expect(document.body.style.overflow).not.toBe('hidden')
  })
  it('keeps focus in the top dialog and closes only that dialog',()=>{
    render(<Example/>)
    fireEvent.click(screen.getByRole('button',{name:'Open form'}))
    const opener=screen.getByRole('button',{name:'Open details'})
    opener.focus()
    fireEvent.click(opener)
    const nested=screen.getByRole('dialog',{name:'Details'})
    expect(nested.contains(document.activeElement)).toBe(true)
    screen.getByRole('button',{name:'Open form'}).focus()
    expect(nested.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(document.activeElement!,{key:'Escape'})
    expect(screen.queryByRole('dialog',{name:'Details'})).toBeNull()
    expect(screen.getByRole('dialog',{name:'Edit family member'})).toBeTruthy()
    expect(document.activeElement).toBe(opener)
    expect(document.body.style.overflow).toBe('hidden')
  })
  it('does not reset focus when the parent callback changes',()=>{
    const view=render(<Sheet open title="Edit" onClose={vi.fn()}><label>Name<input/></label></Sheet>)
    const field=screen.getByRole('textbox',{name:'Name'})
    field.focus()
    const onClose=vi.fn()
    view.rerender(<Sheet open title="Edit" onClose={onClose}><label>Name<input/></label></Sheet>)
    expect(document.activeElement).toBe(field)
    fireEvent.keyDown(field,{key:'Escape'})
    expect(onClose).toHaveBeenCalledOnce()
  })
})
