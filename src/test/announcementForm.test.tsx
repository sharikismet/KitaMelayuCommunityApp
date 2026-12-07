import {describe,it,expect} from 'vitest'
import {announcementScheduleInput,announcementScheduleIso,announcementFormError} from '@/lib/announcementForm'
describe('announcement validation and Colombo scheduling',()=>{
  it('requires nonblank title and message',()=>{
    expect(announcementFormError('  ','valid body','')).toContain('title')
    expect(announcementFormError('Valid title','  ','')).toContain('message')
    expect(announcementFormError('Valid title','Valid message','')).toBeNull()
  })
  it('enforces server length limits',()=>{
    expect(announcementFormError('a'.repeat(141),'valid','')).not.toBeNull()
    expect(announcementFormError('valid','b'.repeat(4001),'')).not.toBeNull()
  })
  it('uses Sri Lanka time regardless of browser timezone',()=>{
    expect(announcementScheduleIso('2026-12-07T22:30')).toBe('2026-12-07T22:30:00+05:30')
    expect(announcementScheduleInput('2026-12-07T17:00:00Z')).toBe('2026-12-07T22:30')
  })
  it('round trips across UTC midnight',()=>{
    expect(announcementScheduleInput('2026-12-07T21:00:00Z')).toBe('2026-12-08T02:30')
    expect(announcementScheduleIso('')).toBeNull()
  })
  it('rejects impossible dates and malformed time',()=>{
    expect(()=>announcementScheduleIso('2026-02-30T09:00')).toThrow()
    expect(()=>announcementScheduleIso('2026-12-07T25:00')).toThrow()
    expect(announcementFormError('valid','valid','not a date')).not.toBeNull()
  })
})
