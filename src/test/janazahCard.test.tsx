import {describe,it,expect} from 'vitest'
import {cardVenue} from '@/screens/janazah/card'
import {INNA_LILLAH_TRANSLITERATION} from '@/screens/janazah/shared'
describe('Janazah card venue content',()=>{
 it('keeps mosque and cemetery names and addresses',()=>{expect(cardVenue('Akbar Town Jumma Masjid','Jumma Masjid Road',7,80)).toEqual(['Akbar Town Jumma Masjid','Jumma Masjid Road']);expect(cardVenue(null,'Known burial location')).toEqual(['Known burial location'])})
 it('uses coordinates only when text is absent',()=>{expect(cardVenue(null,null,7,80)).toEqual(['7.000000, 80.000000']);expect(cardVenue(null,null)).toEqual([])})
 it('includes English transliteration',()=>{expect(INNA_LILLAH_TRANSLITERATION).toBe("Inna lillahi wa inna ilayhi raji'un")})
})
