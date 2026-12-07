import {describe,it,expect} from 'vitest'
import {mosqueQuery,parseOsmMosques,validPosition} from '@/lib/osmMosques'
describe('OSM mosque discovery',()=>{
 it('queries nodes ways and relations in a bounded area',()=>{
  const q=mosqueQuery({south:6.8,west:79.8,north:7.1,east:80})
  expect(q).toContain('["religion"="muslim"]')
  expect(q).toContain('["building"="mosque"]')
  expect(q).toContain('out center 300;')
 })
 it('rejects oversized or malformed search areas',()=>{
  expect(()=>mosqueQuery({south:6,west:79,north:10,east:82})).toThrow()
  expect(()=>mosqueQuery({south:7,west:79,north:6,east:80})).toThrow()
  expect(validPosition(NaN,80)).toBeNull()
  expect(validPosition(91,80)).toBeNull()
 })
 it('supports node and area centres, deduplicates IDs and rejects invalid points',()=>{
  const r=parseOsmMosques({elements:[{type:'node',id:1,lat:7,lon:80,tags:{name:'Fixture'}},{type:'node',id:1,lat:7,lon:80,tags:{name:'Fixture'}},{type:'way',id:2,center:{lat:7.1,lon:80.1}},{type:'way',id:3,center:{lat:999,lon:80}}]})
  expect(r).toHaveLength(2)
  expect(r[1].url).toBe('https://www.openstreetmap.org/way/2')
  expect(r[1].name).toBe('Unnamed mosque')
 })
})
