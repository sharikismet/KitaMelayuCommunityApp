import { describe,it,expect } from 'vitest'
import { ageFromBirthDate,registrationErrors,registrationMetadata,validEmailCode,normalizePhone,validPhone,optionalPhone,hasOptionalPhone,DEFAULT_PHONE } from '@/lib/registration'
const today=new Date('2026-12-08T00:00:00Z')
const student={phone:'+94 77 123 4567',dateOfBirth:'2000-12-08',employment:'Student',occupation:'',city:'Wattala',district:'Gampaha'}
describe('private signup details',()=>{
 it('computes age using Sri Lanka birthday boundaries',()=>{expect(ageFromBirthDate('2008-12-08',today)).toBe(18);expect(ageFromBirthDate('2008-12-09',today)).toBe(17)})
 it('rejects impossible dates and future birthdays',()=>{expect(ageFromBirthDate('2000-02-30',today)).toBeNull();expect(ageFromBirthDate('2027-01-01',today)).toBeNull()})
 it('accepts students without employment',()=>{expect(registrationErrors(student,today)).toEqual({});expect(registrationMetadata(student).registration_details.occupation).toBe('Student')})
 it('rejects malformed phone and invalid or underage dates',()=>{expect(registrationErrors({...student,phone:'hello',dateOfBirth:'2010-01-01'},today)).toMatchObject({phone:expect.any(String),dateOfBirth:expect.any(String)})})
 it('validates city and district and stores private registration details',()=>{expect(registrationErrors({...student,city:'',district:'wrong'},today)).toMatchObject({city:expect.any(String),district:expect.any(String)});expect(registrationMetadata(student).registration_details).toMatchObject({city:'Wattala',district:'Gampaha'});expect(registrationErrors({...student,city:'Seoul',district:'Outside Sri Lanka'},today)).toEqual({})})
 it('requires an occupation when employed',()=>{expect(registrationErrors({...student,employment:'Employed'},today).occupation).toBeTruthy()})
 it('normalizes local and prefixed Sri Lankan numbers without duplicating +94',()=>{for(const number of ['0771234567','771234567','+94 0771234567','+94 77 123 4567'])expect(normalizePhone(number)).toBe('+94771234567');expect(validPhone('+94 ')).toBe(false);expect(validPhone('+9477')).toBe(false);expect(validPhone('+821012345678')).toBe(true)})
 it('never stores an untouched country-code default in an optional phone field',()=>{expect(DEFAULT_PHONE).toBe('+94 ');expect(optionalPhone(DEFAULT_PHONE)).toBeNull();expect(optionalPhone('')).toBeNull();expect(hasOptionalPhone(DEFAULT_PHONE)).toBe(false);expect(optionalPhone('+94 0771234567')).toBe('+94771234567');expect(optionalPhone('+821012345678')).toBe('+821012345678');expect(()=>optionalPhone('+94 7')).toThrow()})
 it('keeps first name, middle names and surname separate in signup metadata',()=>{expect(registrationMetadata({...student,firstName:'Amina',middleName:'Noor Aisha',surname:'Van Salleh'}).registration_details).toMatchObject({first_name:'Amina',middle_names:'Noor Aisha',surname:'Van Salleh'})})
 it('accepts only complete six or eight digit codes',()=>{for(const code of ['123456','12345678'])expect(validEmailCode(code)).toBe(true);for(const code of ['1234567','12345','abcdef'])expect(validEmailCode(code)).toBe(false)})
})
