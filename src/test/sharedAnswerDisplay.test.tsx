import {describe,it,expect} from 'vitest'
import {sharedAnswerGroups} from '@/lib/sharedAnswerDisplay'
const row=(a:Parameters<typeof sharedAnswerGroups>[0],key:string)=>sharedAnswerGroups(a).flatMap(s=>s.rows).find(r=>r.key===key)
describe('server-shared custom answer display',()=>{
 it('shows custom-only hobbies without requiring fixed options',()=>{expect(row({custom_hobbies:'Gaming, making apps'},'hobbies')?.text).toBe('Gaming, making apps')})
 it('combines fixed and additional interests',()=>{expect(row({hobbies:['reading'],custom_hobbies:'Gaming'},'hobbies')?.text).toBe('Reading, Gaming')})
 it('shows a shared scalar custom answer instead of its fixed fallback',()=>{expect(row({timeline:'1_2y',custom_timeline:'After graduation'},'timeline')?.text).toBe('After graduation')})
 it('does not display consent flags or unknown questions',()=>{expect(sharedAnswerGroups({share_custom_hobbies:'yes',custom_unknown:'secret'})).toEqual([])})
})
