import {describe,it,expect} from 'vitest'
import {cleanupPlan} from '../../supabase/functions/media-cleanup/scope'
describe('cleanup operator scope',()=>{
 it('preserves existing single bucket operation',()=>expect(cleanupPlan('avatars',true)).toEqual({buckets:['avatars'],limitPerBucket:25}))
 it('prioritises identity documents and reserves avatar capacity',()=>expect(cleanupPlan('avatars,matrimony-verification',true)).toEqual({buckets:['matrimony-verification','avatars'],limitPerBucket:12}))
 it('rejects empty destructive scope',()=>expect(()=>cleanupPlan(undefined,true)).toThrow())
 it('allows missing scope only for read-only preview',()=>expect(cleanupPlan(undefined,false).buckets).toEqual([]))
 it.each(['*','avatars,unknown','avatars,','avatars,avatars','all-managed-buckets',' '])('rejects malformed scope %s',scope=>expect(()=>cleanupPlan(scope,true)).toThrow())
 it('never exceeds the existing 25-file total claim budget',()=>{const plan=cleanupPlan('avatars,janazah-photos,matrimony-verification,matrimony-photos,genealogy-archive,community-media,services-media',true);expect(plan.buckets.length*plan.limitPerBucket).toBeLessThanOrEqual(25)})
})
