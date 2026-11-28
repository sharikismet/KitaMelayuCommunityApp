/**
 * Deterministic, weighted compatibility scoring.
 *
 * Only fields BOTH people have chosen to provide are compared; a missing
 * answer reduces the weight considered rather than counting against anyone.
 * Scores describe overlap in stated preferences and values. They are not a
 * prediction or guarantee of relationship success.
 */
export type MatrimonyAnswers = {
  marriageTimeline?: 'within-1-year' | '1-2-years' | '2-plus-years'
  religiosity?: 1 | 2 | 3 | 4 | 5
  wantsChildren?: 'yes' | 'open' | 'no'
  familyInvolvement?: 'high' | 'moderate' | 'low'
  livingPreference?: 'with-family' | 'nearby' | 'independent'
  relocate?: boolean
  smoking?: boolean
  education?: 1 | 2 | 3 | 4
  values?: string[]
  interests?: string[]
}

export type CategoryKey = 'goals' | 'values' | 'family' | 'lifestyle' | 'interests'

export const WEIGHTS: Record<CategoryKey, number> = {
  goals: 0.3,
  values: 0.25,
  family: 0.2,
  lifestyle: 0.15,
  interests: 0.1,
}

export const CATEGORY_LABEL: Record<CategoryKey, string> = {
  goals: 'Marriage goals',
  values: 'Faith & values',
  family: 'Family life',
  lifestyle: 'Lifestyle',
  interests: 'Shared interests',
}

export type CompatibilityResult = {
  score: number
  categories: { key: CategoryKey; score: number | null }[]
  highlights: string[]
  coverage: number
}

const ordinal = (a: number, b: number, range: number) => 1 - Math.abs(a - b) / range
const jaccard = (a: string[], b: string[]) => {
  const A = new Set(a)
  const inter = [...new Set(b)].filter((x) => A.has(x)).length
  const union = new Set([...a, ...b]).size
  return union ? inter / union : 0
}
const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null)
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null
}
const both = <T,>(a: T | undefined, b: T | undefined) => a !== undefined && b !== undefined

const TIMELINE = { 'within-1-year': 0, '1-2-years': 1, '2-plus-years': 2 }
const CHILDREN = { yes: 0, open: 1, no: 2 }
const INVOLVE = { high: 0, moderate: 1, low: 2 }

export function computeCompatibility(a: MatrimonyAnswers, b: MatrimonyAnswers): CompatibilityResult {
  const goals = avg([
    both(a.marriageTimeline, b.marriageTimeline) ? ordinal(TIMELINE[a.marriageTimeline!], TIMELINE[b.marriageTimeline!], 2) : null,
    both(a.wantsChildren, b.wantsChildren) ? ordinal(CHILDREN[a.wantsChildren!], CHILDREN[b.wantsChildren!], 2) : null,
  ])
  const values = avg([
    both(a.religiosity, b.religiosity) ? ordinal(a.religiosity!, b.religiosity!, 4) : null,
    a.values?.length && b.values?.length ? Math.min(1, jaccard(a.values, b.values) * 1.6) : null,
  ])
  const family = avg([
    both(a.familyInvolvement, b.familyInvolvement) ? ordinal(INVOLVE[a.familyInvolvement!], INVOLVE[b.familyInvolvement!], 2) : null,
    both(a.livingPreference, b.livingPreference) ? (a.livingPreference === b.livingPreference ? 1 : 0.5) : null,
  ])
  const lifestyle = avg([
    both(a.smoking, b.smoking) ? (a.smoking === b.smoking ? 1 : 0) : null,
    both(a.relocate, b.relocate) ? (a.relocate === b.relocate ? 1 : 0.6) : null,
    both(a.education, b.education) ? ordinal(a.education!, b.education!, 3) : null,
  ])
  const interests = a.interests?.length && b.interests?.length ? Math.min(1, jaccard(a.interests, b.interests) * 2) : null

  const raw: Record<CategoryKey, number | null> = { goals, values, family, lifestyle, interests }
  let total = 0
  let weight = 0
  for (const k of Object.keys(WEIGHTS) as CategoryKey[]) {
    if (raw[k] === null) continue
    total += raw[k]! * WEIGHTS[k]
    weight += WEIGHTS[k]
  }

  const categories = (Object.keys(WEIGHTS) as CategoryKey[]).map((key) => ({
    key,
    score: raw[key] === null ? null : Math.round(raw[key]! * 100),
  }))

  const highlights: string[] = []
  if (a.marriageTimeline && a.marriageTimeline === b.marriageTimeline) highlights.push('Same marriage timeline')
  if (both(a.religiosity, b.religiosity) && Math.abs(a.religiosity! - b.religiosity!) <= 1) highlights.push('Similar religious practice')
  if (a.familyInvolvement && a.familyInvolvement === b.familyInvolvement) highlights.push('Aligned on family involvement')
  const sharedValues = (a.values ?? []).filter((v) => b.values?.includes(v))
  if (sharedValues.length) highlights.push(`Both value ${sharedValues.slice(0, 2).join(' and ').toLowerCase()}`)
  const sharedInterests = (a.interests ?? []).filter((v) => b.interests?.includes(v))
  if (sharedInterests.length) highlights.push(`Shared interest in ${sharedInterests.slice(0, 2).join(' and ').toLowerCase()}`)

  return { score: weight ? Math.round((total / weight) * 100) : 0, categories, highlights, coverage: Math.round(weight * 100) }
}
