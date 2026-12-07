import {describe,it,expect} from 'vitest'
import {positionMapUrl,mapUrlPosition,googleNavigationUrl,storedPosition,trustedGoogleMapUrl} from '@/lib/venueMaps'
describe('public venue navigation',()=>{
 it('round trips confirmed pins',()=>{expect(mapUrlPosition(positionMapUrl({lat:7.123456,lng:80.123456}))).toEqual({lat:7.123456,lng:80.123456})})
 it('uses exact destination without supplying personal origin',()=>{const u=new URL(googleNavigationUrl({lat:7,lng:80},'Other place')!);expect(u.searchParams.get('destination')).toBe('7.000000,80.000000');expect(u.searchParams.get('dir_action')).toBe('navigate');expect(u.searchParams.has('origin')).toBe(false)})
 it('does not invent pins or accept untrusted links',()=>{expect(mapUrlPosition('https://maps.app.goo.gl/abc')).toBeNull();expect(mapUrlPosition('https://www.google.com.evil.test/maps?query=7,80')).toBeNull();expect(trustedGoogleMapUrl('https://www.google.com.evil.test/maps')).toBeNull();expect(storedPosition('',80)).toBeNull();expect(storedPosition(91,80)).toBeNull();expect(googleNavigationUrl(null,'https://evil.test')).toBeNull()})
})
