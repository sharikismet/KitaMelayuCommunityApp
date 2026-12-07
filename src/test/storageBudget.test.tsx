import { describe,expect,it } from 'vitest'
import { storageWarning } from '@/lib/storageBudget'
describe('free storage planning warnings',()=>{
  it('uses the agreed thresholds without rounding across boundaries',()=>{
    for(const [n,level] of [[599999999,'normal'],[600000000,'monitor'],[750000000,'review'],[900000000,'critical'],[950000000,'review uploads']] as const)expect(storageWarning(n).level).toBe(level)
  })
  it('reports usage beyond budget rather than hiding it',()=>expect(storageWarning(1100000000).percent).toBeCloseTo(110))
})
