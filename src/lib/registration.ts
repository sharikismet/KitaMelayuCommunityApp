import {DISTRICTS} from '@/data/districts'
export const EMPLOYMENT_OPTIONS=['Student','Employed','Self-employed','Business owner','Seeking employment','Homemaker','Retired','Other','Prefer not to say'] as const
export type RegistrationDetails={firstName?:string;middleName?:string;surname?:string;phone:string;dateOfBirth:string;employment:string;occupation:string;city:string;district:string}
export function ageFromBirthDate(value:string,today=new Date()):number|null{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null
  const [y,m,d]=value.split('-').map(Number)
  const birth=new Date(Date.UTC(y,m-1,d))
  if(birth.getUTCFullYear()!==y||birth.getUTCMonth()!==m-1||birth.getUTCDate()!==d)return null
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Colombo',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(today)
  const part=(key:string)=>Number(parts.find(p=>p.type===key)?.value)
  const age=part('year')-y-Number(part('month')<m||(part('month')===m&&part('day')<d))
  return age>=0&&age<=120?age:null
}
/** Normalize local Sri Lankan numbers while allowing an explicit overseas country code. */
export function normalizePhone(value:string):string{
  const phone=value.trim().replace(/[\s()-]/g,'')
  if(/^\+940\d+$/.test(phone))return '+94'+phone.slice(4)
  if(/^0\d{9}$/.test(phone))return '+94'+phone.slice(1)
  if(/^[1-9]\d{8}$/.test(phone))return '+94'+phone
  if(/^0094\d+$/.test(phone))return normalizePhone('+'+phone.slice(2))
  return phone
}
export function validPhone(value:string):boolean{
  const phone=normalizePhone(value)
  return phone.startsWith('+94')?/^\+94[1-9]\d{8}$/.test(phone):/^\+[1-9]\d{6,14}$/.test(phone)
}
export const DEFAULT_PHONE = '+94 '
export function optionalPhone(value:string):string|null{const raw=value.trim();if(!raw||raw==='+94')return null;if(!validPhone(raw))throw new Error('Enter a valid phone number, e.g. +94 77 123 4567.');return normalizePhone(raw)}
export const hasOptionalPhone=(value:string)=>!!value.trim()&&value.trim()!=='+94'
export function registrationErrors(f:RegistrationDetails,today=new Date()):Record<string,string>{
  const errors:Record<string,string>={}
  if(!validPhone(f.phone))errors.phone='Enter a valid mobile number, including your country code if applicable.'
  if(f.city.trim().length<2||f.city.trim().length>100)errors.city='Enter your city or town (2–100 characters).'
  if(f.district!=='Outside Sri Lanka'&&!DISTRICTS.some(d=>d===f.district))errors.district='Choose your district.'
  const age=ageFromBirthDate(f.dateOfBirth,today)
  if(age===null||age<18)errors.dateOfBirth='Enter a valid date of birth. Members must be 18 or older.'
  if(!EMPLOYMENT_OPTIONS.some(o=>o===f.employment))errors.employment='Choose your current status.'
  if(f.occupation.trim().length>100)errors.occupation='Use up to 100 characters.'
  if(['Employed','Self-employed','Business owner','Other'].includes(f.employment)&&!f.occupation.trim())errors.occupation='Enter your occupation.'
  return errors
}
/** Self-declared onboarding data, never an authorization or identity claim. */
export function registrationMetadata(f:RegistrationDetails){
  if(Object.keys(registrationErrors(f)).length)throw new Error('Check your registration details.')
  return {registration_details:{...(f.firstName!==undefined?{first_name:f.firstName.trim(),middle_names:f.middleName?.trim()||null,surname:f.surname?.trim()||null}:{}),phone:normalizePhone(f.phone),date_of_birth:f.dateOfBirth,employment:f.employment,occupation:f.occupation.trim()||f.employment,city:f.city.trim(),district:f.district}}
}
export const validEmailCode=(code:string)=>/^(?:\d{6}|\d{8})$/.test(code)
