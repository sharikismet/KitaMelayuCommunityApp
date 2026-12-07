/**
 * Kita Matrimony — intelligent compatibility matching using a transparent weighted algorithm.
 *
 * This file is the single specification of the compatibility questionnaire and the
 * reference implementation of the scoring rules. The authoritative calculation runs in
 * the database (`public.matrimony_compat` in 0006_matrimony.sql), which holds an identical
 * copy of QUESTIONS in `public.matrimony_questions`, so other members' private answers
 * never reach the browser. The database tests assert that both implementations agree.
 *
 * Rules
 *  - Only questions BOTH members chose to answer are compared. An unanswered question
 *    never counts against anyone and nothing is inferred about it.
 *  - Per-question similarity (0–1):
 *      scale   1–5 importance:          1 − |a − b| / 4
 *      ordinal ordered options:         1 − |index(a) − index(b)| / (options − 1)
 *      exact   unordered options:       1 if equal; 0.75 if either chose "flexible"; else 0
 *      multi   several options:         shared options / size of the smaller selection
 *  - A category score is the mean similarity of its shared questions.
 *  - The overall score is the weighted mean of categories that have shared answers,
 *    reported as a whole percentage between 0 and 100 (rounded half up).
 *  - Coverage (shared questions ÷ all questions) is reported separately. A percentage is
 *    shown only when coverage ≥ MIN_COVERAGE, at least one marriage-goals question is
 *    shared, and at least MIN_CATEGORIES categories have shared answers. Otherwise the
 *    result is "insufficient information" — never a misleading high score.
 *
 * Scores describe overlap in stated preferences and values. They are not a prediction
 * or guarantee of marital success. An optional AI-written explanation could later be
 * layered on top of `CompatibilityResult` without replacing this engine.
 */

export type CategoryKey = 'goals' | 'values' | 'family' | 'lifestyle' | 'interests'
export type QuestionKind = 'scale' | 'ordinal' | 'exact' | 'multi'
export type SectionKey = 'intentions' | 'values' | 'faith' | 'family' | 'career' | 'lifestyle' | 'communication' | 'interests'

export type Question = {
  key: string
  section: SectionKey
  category: CategoryKey
  kind: QuestionKind
  label: string
  prompt: string
  /** Ordered for `ordinal`; [value, label]. Empty for `scale`. */
  options: [string, string][]
  /** Voluntary personal beliefs — never required, never inferred. */
  sensitive?: boolean
}

export const WEIGHTS: Record<CategoryKey, number> = { goals: 0.3, values: 0.25, family: 0.2, lifestyle: 0.15, interests: 0.1 }
export const CATEGORY_LABEL: Record<CategoryKey, string> = {
  goals: 'Marriage goals',
  values: 'Faith & personal values',
  family: 'Family life',
  lifestyle: 'Lifestyle',
  interests: 'Shared interests',
}
export const MIN_COVERAGE = 30
export const MIN_CATEGORIES = 3

export const SECTIONS: { key: SectionKey; title: string; intro: string }[] = [
  { key: 'intentions', title: 'Marriage intentions', intro: 'What you hope for in marriage and when.' },
  { key: 'values', title: 'Personal values', intro: 'How important each of these is to you in a marriage.' },
  { key: 'faith', title: 'Faith & practice', intro: 'Entirely optional. Answer only what you are comfortable sharing.' },
  { key: 'family', title: 'Family life', intro: 'Family involvement, living arrangements and children.' },
  { key: 'career', title: 'Education & career', intro: 'Ambitions and balance. We never ask about income or assets.' },
  { key: 'lifestyle', title: 'Lifestyle', intro: 'Everyday habits and where you would like to live.' },
  { key: 'communication', title: 'Communication', intro: 'How you connect, support and resolve differences.' },
  { key: 'interests', title: 'Interests', intro: 'Choose any that you genuinely enjoy.' },
]

const SCALE: [string, string][] = []
const q = (key: string, section: SectionKey, category: CategoryKey, kind: QuestionKind, label: string, prompt: string, options: [string, string][] = SCALE, sensitive = false): Question => ({ key, section, category, kind, label, prompt, options, sensitive })

export const QUESTIONS: Question[] = [
  q('reasons', 'intentions', 'goals', 'multi', 'reasons for marriage', 'Why are you seeking marriage?', [
    ['companionship', 'Lifelong companionship'],
    ['faith', 'Completing half of my faith'],
    ['family', 'Building a family'],
    ['partnership', 'A true partnership'],
    ['children', 'Raising children'],
    ['stability', 'Stability and security'],
  ]),
  q('timeline', 'intentions', 'goals', 'ordinal', 'marriage timeline', 'When would you ideally like to marry?', [
    ['within_6m', 'Within 6 months'],
    ['6_12m', '6–12 months'],
    ['1_2y', '1–2 years'],
    ['2y_plus', 'More than 2 years'],
  ]),
  q('expectations', 'intentions', 'goals', 'multi', 'long-term expectations', 'What do you expect from a long-term marriage?', [
    ['lifelong_commitment', 'Lifelong commitment'],
    ['equal_partnership', 'Equal partnership'],
    ['shared_growth', 'Growing together'],
    ['defined_roles', 'Clearly defined roles'],
    ['shared_faith', 'A shared faith journey'],
  ]),
  q('v_honesty', 'values', 'values', 'scale', 'honesty', 'Honesty'),
  q('v_trust', 'values', 'values', 'scale', 'trust', 'Trust'),
  q('v_respect', 'values', 'values', 'scale', 'respect', 'Respect'),
  q('v_independence', 'values', 'values', 'scale', 'independence', 'Personal independence'),
  q('v_community', 'values', 'values', 'scale', 'community involvement', 'Community involvement'),
  q('v_traditions', 'values', 'values', 'scale', 'cultural traditions', 'Sri Lankan Malay cultural traditions'),
  q('faith_importance', 'faith', 'values', 'scale', 'the role of faith', 'How central is faith to your daily life?', SCALE, true),
  q('faith_practice', 'faith', 'values', 'exact', 'religious practice', 'What do you expect regarding religious practice in marriage?', [
    ['similar_practice', 'A similar level of practice'],
    ['respect_differences', 'Mutual respect for differences'],
    ['private_matter', 'A private matter for each of us'],
  ], true),
  q('faith_shared', 'faith', 'values', 'scale', 'shared beliefs', 'How important are shared beliefs in a partner?', SCALE, true),
  q('family_involvement', 'family', 'family', 'ordinal', 'family involvement', 'How involved would you like families to be?', [
    ['high', 'Closely involved'],
    ['moderate', 'Involved in key decisions'],
    ['low', 'Mostly our own decisions'],
  ]),
  q('living', 'family', 'family', 'exact', 'living arrangements', 'Where would you like to live after marriage?', [
    ['with_family', 'With family'],
    ['near_family', 'Near family'],
    ['independent', 'Independently'],
    ['flexible', 'Flexible'],
  ]),
  q('extended_family', 'family', 'family', 'ordinal', 'extended family', 'Your relationship with extended family', [
    ['very_close', 'Very close'],
    ['close', 'Close'],
    ['some_distance', 'Some distance'],
  ]),
  q('children', 'family', 'family', 'ordinal', 'children', 'Would you like children in future?', [
    ['want', 'Yes'],
    ['open', 'Open to it'],
    ['not_want', 'No'],
  ]),
  q('education_importance', 'career', 'lifestyle', 'scale', 'education', 'How important is education to you?'),
  q('career_ambition', 'career', 'lifestyle', 'ordinal', 'career ambitions', 'Your career ambitions', [
    ['highly_ambitious', 'Highly ambitious'],
    ['balanced', 'Balanced'],
    ['family_first', 'Family first'],
  ]),
  q('work_life', 'career', 'lifestyle', 'ordinal', 'work-life balance', 'Your ideal work-life balance', [
    ['career_focused', 'Career-focused'],
    ['balanced', 'Balanced'],
    ['family_focused', 'Family-focused'],
  ]),
  q('finances', 'career', 'lifestyle', 'exact', 'financial expectations', 'How would you like to manage household finances?', [
    ['shared_planning', 'Plan together'],
    ['one_provider', 'One main provider'],
    ['independent', 'Mostly independent'],
    ['flexible', 'Flexible'],
  ]),
  q('smoking', 'lifestyle', 'lifestyle', 'exact', 'smoking', 'Do you smoke?', [
    ['non_smoker', 'No'],
    ['occasional', 'Occasionally'],
    ['smoker', 'Yes'],
  ]),
  q('social', 'lifestyle', 'lifestyle', 'ordinal', 'social life', 'Your social life', [
    ['quiet', 'Quiet and close-knit'],
    ['balanced', 'Balanced'],
    ['very_social', 'Very social'],
  ]),
  q('travel', 'lifestyle', 'lifestyle', 'ordinal', 'travel', 'How do you feel about travel?', [
    ['love_travel', 'Love to travel'],
    ['occasional', 'Occasionally'],
    ['rarely', 'Prefer home'],
  ]),
  q('routine', 'lifestyle', 'lifestyle', 'ordinal', 'daily routine', 'Your daily routine', [
    ['early_riser', 'Early riser'],
    ['flexible', 'Flexible'],
    ['night_owl', 'Night owl'],
  ]),
  q('relocation', 'lifestyle', 'lifestyle', 'ordinal', 'relocation', 'Would you relocate after marriage?', [
    ['open_abroad', 'Yes, including abroad'],
    ['open_in_country', 'Within my country'],
    ['prefer_stay', 'I prefer to stay'],
  ]),
  q('comm_frequency', 'communication', 'values', 'ordinal', 'communication', 'How often do you like to stay in touch?', [
    ['constant', 'Throughout the day'],
    ['daily', 'Daily'],
    ['relaxed', 'Relaxed'],
  ]),
  q('conflict', 'communication', 'values', 'exact', 'resolving disagreements', 'How do you prefer to resolve disagreements?', [
    ['talk_soon', 'Talk it through soon'],
    ['cool_off', 'Take time, then talk'],
    ['seek_counsel', 'Seek trusted counsel'],
    ['flexible', 'Depends on the situation'],
  ]),
  q('support', 'communication', 'values', 'multi', 'emotional support', 'How do you like to give and receive support?', [
    ['listening', 'Listening'],
    ['practical_help', 'Practical help'],
    ['encouragement', 'Encouragement'],
    ['quality_time', 'Quality time'],
    ['space', 'Giving space'],
  ]),
  q('boundaries', 'communication', 'values', 'scale', 'personal boundaries', 'How important is personal space to you?'),
  q('hobbies', 'interests', 'interests', 'multi', 'hobbies', 'Hobbies', [
    ['reading', 'Reading'],
    ['cooking', 'Cooking'],
    ['music', 'Music'],
    ['art', 'Art'],
    ['gardening', 'Gardening'],
    ['photography', 'Photography'],
    ['writing', 'Writing'],
    ['film', 'Film'],
    ['technology', 'Technology'],
    ['fitness', 'Fitness'],
    ['outdoors', 'The outdoors'],
    ['crafts', 'Crafts'],
  ]),
  q('sports', 'interests', 'interests', 'multi', 'sports', 'Sports', [
    ['cricket', 'Cricket'],
    ['football', 'Football'],
    ['badminton', 'Badminton'],
    ['swimming', 'Swimming'],
    ['running', 'Running'],
    ['hiking', 'Hiking'],
    ['rugby', 'Rugby'],
    ['volleyball', 'Volleyball'],
    ['martial_arts', 'Martial arts'],
  ]),
  q('cultural', 'interests', 'interests', 'multi', 'cultural interests', 'Cultural interests', [
    ['malay_heritage', 'Malay heritage'],
    ['language', 'Sri Lankan Malay language'],
    ['cuisine', 'Traditional cuisine'],
    ['music_dance', 'Music & dance'],
    ['history', 'History'],
    ['festivals', 'Festivals'],
  ]),
  q('community', 'interests', 'interests', 'multi', 'community activities', 'Community activities', [
    ['volunteering', 'Volunteering'],
    ['mosque_activities', 'Mosque activities'],
    ['associations', 'Associations'],
    ['youth_work', 'Youth work'],
    ['charity', 'Charity'],
    ['sports_clubs', 'Sports clubs'],
  ]),
]

export const SCALE_LABELS = ['Less important', 'Somewhat', 'Important', 'Very important', 'Essential']
export const QUESTION_BY_KEY = Object.fromEntries(QUESTIONS.map((x) => [x.key, x])) as Record<string, Question>
export const OPTION_LABEL: Record<string, string> = Object.fromEntries(QUESTIONS.flatMap((x) => x.options))

export type AnswerValue = number | string | string[]
export type Answers = Record<string, AnswerValue>

export type CategoryResult = { key: CategoryKey; score: number | null; shared: number; total: number }
export type CompatibilityResult = {
  /** null when there is insufficient shared information. */
  score: number | null
  status: 'ok' | 'insufficient'
  coverage: number
  categories: CategoryResult[]
  /** Question keys where both members' answers align (outside marriage goals). */
  shared: string[]
  /** Marriage-goal question keys that align. */
  goals: string[]
  /** Question keys with clearly different answers. Only the topic is shown, never the other person's answer. */
  differences: string[]
  /** Interest options both members selected. */
  interests: string[]
}

const answered = (v: AnswerValue | undefined) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0)
const half = (x: number) => Math.floor(x + 0.5)

export function similarity(question: Question, a: AnswerValue, b: AnswerValue): number {
  const values = question.options.map(([v]) => v)
  switch (question.kind) {
    case 'scale':
      return 1 - Math.abs(Number(a) - Number(b)) / 4
    case 'ordinal':
      return 1 - Math.abs(values.indexOf(String(a)) - values.indexOf(String(b))) / Math.max(values.length - 1, 1)
    case 'exact':
      return a === b ? 1 : a === 'flexible' || b === 'flexible' ? 0.75 : 0
    case 'multi': {
      const A = a as string[]
      const B = new Set(b as string[])
      return A.filter((x) => B.has(x)).length / Math.min(A.length, B.size)
    }
  }
}

const normalizeCustom=(v:string)=>v.toLowerCase().replace(/_/g,' ').replace(/\s+/g,' ').trim()
const customText=(a:Answers,q:Question)=>q.kind!=='scale'&&typeof a['custom_'+q.key]==='string'?normalizeCustom(a['custom_'+q.key] as string):''
const hasAnswer=(a:Answers,q:Question)=>answered(a[q.key])||!!customText(a,q)
const customItems=(v:AnswerValue|undefined,c:string)=>[...new Set([...(Array.isArray(v)?v:[]),...c.split(/[,;\n]+/)].map(normalizeCustom).filter(Boolean))]
/** Reference implementation; must match public.matrimony_compat(). */
export function computeCompatibility(a: Answers, b: Answers): CompatibilityResult {
  const sums: Record<CategoryKey, { sum: number; shared: number; total: number }> = {
    goals: { sum: 0, shared: 0, total: 0 },
    values: { sum: 0, shared: 0, total: 0 },
    family: { sum: 0, shared: 0, total: 0 },
    lifestyle: { sum: 0, shared: 0, total: 0 },
    interests: { sum: 0, shared: 0, total: 0 },
  }
  const shared: string[] = []
  const goals: string[] = []
  const differences: string[] = []
  const interests: string[] = []
  let sharedCount = 0
  for (const question of QUESTIONS) {
    const c = sums[question.category]
    c.total++
    if (!hasAnswer(a,question)||!hasAnswer(b,question)) continue
    const ca=customText(a,question),cb=customText(b,question)
    let s:number
    if(question.kind==='multi'&&(ca||cb)){
      const A=customItems(a[question.key],ca),B=customItems(b[question.key],cb)
      if(!A.length||!B.length)continue
      s=A.filter(x=>B.includes(x)).length/Math.min(A.length,B.length)
    }else if((question.kind==='ordinal'||question.kind==='exact')&&(ca||cb)){
      const A=ca||normalizeCustom(String(a[question.key])),B=cb||normalizeCustom(String(b[question.key]))
      s=A===B?1:question.kind==='exact'&&(A==='flexible'||B==='flexible')?0.75:0
    }else s=similarity(question,a[question.key],b[question.key])
    c.sum += s
    c.shared++
    sharedCount++
    if (question.category === 'interests') {
      const B = new Set(Array.isArray(b[question.key])?b[question.key] as string[]:[])
      interests.push(...(Array.isArray(a[question.key])?a[question.key] as string[]:[]).filter((x) => B.has(x)))
    } else if (s >= 0.75) (question.category === 'goals' ? goals : shared).push(question.key)
    else if (s <= 0.34) differences.push(question.key)
  }
  let total = 0
  let weight = 0
  let used = 0
  const categories = (Object.keys(WEIGHTS) as CategoryKey[]).map((key) => {
    const c = sums[key]
    if (!c.shared) return { key, score: null, shared: 0, total: c.total }
    const mean = c.sum / c.shared
    total += mean * WEIGHTS[key]
    weight += WEIGHTS[key]
    used++
    return { key, score: half(mean * 100), shared: c.shared, total: c.total }
  })
  const coverage = half((sharedCount / QUESTIONS.length) * 100)
  const sufficient = coverage >= MIN_COVERAGE && sums.goals.shared > 0 && used >= MIN_CATEGORIES
  return {
    score: sufficient ? Math.min(100, Math.max(0, half((total / weight) * 100))) : null,
    status: sufficient ? 'ok' : 'insufficient',
    coverage,
    categories,
    shared,
    goals,
    differences,
    interests: interests.slice(0, 12),
  }
}

/** Share of the questionnaire a member has answered (their own progress, 0–100). */
export const answeredShare = (a: Answers) => half((QUESTIONS.filter((x) => hasAnswer(a,x)).length / QUESTIONS.length) * 100)
export const sectionProgress = (a: Answers, section: SectionKey) => {
  const qs = QUESTIONS.filter((x) => x.section === section)
  return { done: qs.filter((x) => hasAnswer(a,x)).length, total: qs.length }
}
