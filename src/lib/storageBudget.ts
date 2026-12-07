// Owner-approved planning budget, not a live provider quota or billing API.
export const STORAGE_PLANNING_BYTES=1_000_000_000
export function storageWarning(knownBytes:number){
  const percent=Math.max(0,knownBytes)/STORAGE_PLANNING_BYTES*100
  return {percent,level:percent>=95?'review uploads':percent>=90?'critical':percent>=75?'review':percent>=60?'monitor':'normal'}
}
