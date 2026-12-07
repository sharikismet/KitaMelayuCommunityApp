import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ChoiceCards } from '@/components/ui/ChoiceCards'
afterEach(cleanup)
function Fixture(){
  const [value,setValue]=useState('unknown')
  return <><ChoiceCards label="Living status" value={value} onChange={setValue} options={[[ 'living','Living'],['deceased','Deceased'],['unknown','Unknown']]}/><ChoiceCards label="Second group" value="unknown" onChange={()=>{}} options={[[ 'unknown','Unknown']]}/></>
}
describe('mobile choice cards',()=>{
  it('exposes labelled native radios and preserves selected state',()=>{
    render(<Fixture/>)
    const group=screen.getByRole('group',{name:'Living status'})
    const living=within(group).getByRole('radio',{name:'Living'}) as HTMLInputElement
    const unknown=within(group).getByRole('radio',{name:'Unknown'}) as HTMLInputElement
    expect(unknown.checked).toBe(true)
    fireEvent.click(living)
    expect(living.checked).toBe(true);expect(unknown.checked).toBe(false)
    expect((within(screen.getByRole('group',{name:'Second group'})).getByRole('radio',{name:'Unknown'}) as HTMLInputElement).checked).toBe(true)
  })
  it('exposes validation error',()=>{
    render(<ChoiceCards label="Category" value="" onChange={()=>{}} options={[['a','Option A']]} error="Choose a category"/>)
    expect(screen.getByRole('alert').textContent).toBe('Choose a category')
  })
})
