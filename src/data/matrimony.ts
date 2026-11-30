import type { EssentialKey } from '@/services/matrimony'

/** Display labels for Kita Matrimony profile and preference values (stored values never change). */
export const GENDER: Record<string, string> = { female: 'Woman', male: 'Man' }
export const SEEKING: Record<string, string> = { male: 'A husband', female: 'A wife' }
export const MARITAL: Record<string, string> = { never_married: 'Never married', divorced: 'Divorced', widowed: 'Widowed' }
export const EDUCATION: Record<string, string> = {
  secondary: 'Secondary school',
  vocational: 'Vocational qualification',
  diploma: 'Diploma',
  bachelors: 'Bachelor’s degree',
  masters: 'Master’s degree',
  doctorate: 'Doctorate',
  other: 'Other',
}
export const LANGUAGES: Record<string, string> = {
  sri_lankan_malay: 'Sri Lankan Malay',
  english: 'English',
  sinhala: 'Sinhala',
  tamil: 'Tamil',
  malay: 'Malay',
  arabic: 'Arabic',
  urdu: 'Urdu',
  other: 'Other',
}
/** Sri Lanka first, then countries with significant Sri Lankan Malay communities. */
export const COUNTRIES = [
  'Sri Lanka', 'Australia', 'United Kingdom', 'United Arab Emirates', 'Saudi Arabia', 'Qatar', 'Kuwait', 'Oman', 'Bahrain',
  'Malaysia', 'Singapore', 'Maldives', 'Canada', 'United States', 'New Zealand', 'Other',
]
export const SHAREABLE_SECTIONS: [string, string][] = [
  ['intentions', 'Marriage intentions'],
  ['values', 'Personal values'],
  ['family', 'Family life'],
  ['career', 'Education & career'],
  ['lifestyle', 'Lifestyle'],
  ['communication', 'Communication'],
  ['interests', 'Interests'],
  ['faith', 'Faith & practice'],
]
export const ESSENTIAL_LABEL: Record<EssentialKey, string> = {
  age: 'Age range',
  location: 'Location',
  marital: 'Marital status',
  education: 'Minimum education',
  timeline: 'Marriage timeline',
  smoking: 'Smoking',
  children: 'Children',
  relocation: 'Relocation',
  family_involvement: 'Family involvement',
  work_life: 'Work-life balance',
  verified_only: 'Identity-verified members only',
}
export const DOCUMENT_TYPES: Record<string, string> = { nic: 'National Identity Card', passport: 'Passport', driving_licence: 'Driving licence' }
export const REPORT_KINDS: [string, string][] = [
  ['profile', 'Inappropriate profile'],
  ['impersonation', 'Suspected impersonation or fake profile'],
  ['safety', 'Safety concern or pressure'],
  ['other', 'Something else'],
]
export const location = (p: { district: string | null; country: string | null }) => [p.district, p.country].filter(Boolean).join(', ') || 'Location not shared'
export const initials = (name: string) => name.trim().slice(0, 1).toUpperCase()
