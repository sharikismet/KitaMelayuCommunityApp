import { describe, expect, it } from 'vitest'
import { ancestorsOf, fmtDate, groupByGeneration, indexGraph, layoutTree, lifespan, visibleSet } from '@/lib/genealogy'
import { findCycle, findDuplicates, parseGedcom, toPayload, writeGedcom } from '@/lib/gedcom'
import type { ExportData, Person, Relationship } from '@/services/roots'

// Controlled fictional family records.
const P = (id: string, given: string, extra: Partial<Person> = {}): Person => ({
  id, tree_id: 't1', given_name: given, surname: 'Kassim', gender: null, living_status: 'deceased', protected: false, minor: false, restricted: false,
  claimed: false, is_me: false, discoverable: false, full: true, version: 1, ...extra,
})
let n = 0
const R = (a: string, b: string, kind: Relationship['kind'] = 'parent_of', subtype = 'biological', status: Relationship['status'] = 'family_confirmed'): Relationship => ({
  id: `r${++n}`, tree_id: 't1', a, b, kind, subtype, label: null, status, start_year: null, end_year: null, notes: null, dispute_note: null, version: 1, created_at: '', confirmed_at: null, sources: 0,
})
const persons = [
  P('gf', 'Yusuf', { gender: 'male' }), P('gm', 'Fatima', { gender: 'female' }), P('gm2', 'Mariam', { gender: 'female' }),
  P('f', 'Rauf', { gender: 'male', living_status: 'living' }), P('m', 'Sabrina', { gender: 'female', living_status: 'living' }),
  P('u', 'Hakim', { gender: 'male' }), P('me', 'Amira', { gender: 'female', living_status: 'living', is_me: true }), P('sib', 'Sara', { living_status: 'living' }),
  P('loose', 'Single parent child', { living_status: 'living' }),
]
const rels = [
  R('gf', 'gm', 'spouse_of', 'spouse'), R('gf', 'gm2', 'spouse_of', 'former_spouse'),
  R('gf', 'f'), R('gm', 'f'), R('gf', 'u'), R('gm2', 'u'),
  R('f', 'm', 'spouse_of', 'spouse'), R('f', 'me'), R('m', 'me'), R('f', 'sib'), R('m', 'sib', 'parent_of', 'adoptive'),
  R('u', 'loose'),
]

describe('genealogy layout', () => {
  const l = layoutTree(persons, rels, { focus: 'me' })
  const node = (id: string) => l.nodes.find((x) => x.id === id)!
  it('assigns generations relative to the focus person from explicit parent records', () => {
    expect(node('me').gen).toBe(0)
    expect(node('f').gen).toBe(-1)
    expect(node('gf').gen).toBe(-2)
    expect(node('loose').gen).toBe(0)
  })
  it('places children below their parents (vertical) and couples on one row', () => {
    expect(node('me').y).toBeGreaterThan(node('f').y)
    expect(node('f').y).toBe(node('m').y)
  })
  it('keeps children of different relationships distinct (one union node per parent pair)', () => {
    const unions = l.nodes.filter((x) => x.kind === 'union').map((x) => x.id).sort()
    expect(unions).toEqual(['u:f+m', 'u:gf+gm', 'u:gf+gm2'])
    expect(l.edges.some((e) => e.source === 'u:gf+gm' && e.target === 'f')).toBe(true)
    expect(l.edges.some((e) => e.source === 'u:gf+gm2' && e.target === 'u')).toBe(true)
  })
  it('draws single parents directly and never invents the unknown parent', () => {
    expect(l.edges.some((e) => e.source === 'u' && e.target === 'loose' && e.kind === 'parent')).toBe(true)
    expect(l.nodes.filter((x) => x.kind === 'person')).toHaveLength(persons.length)
  })
  it('marks mixed biological/adoptive parentage on the child edge', () => {
    expect(l.edges.find((e) => e.target === 'sib')!.subtype).toBe('mixed')
  })
  it('supports a horizontal orientation', () => {
    const h = layoutTree(persons, rels, { focus: 'me', orientation: 'horizontal' })
    const hn = (id: string) => h.nodes.find((x) => x.id === id)!
    expect(hn('me').x).toBeGreaterThan(hn('f').x)
  })
  it('groups a list view by generation', () => {
    const g = groupByGeneration(persons, rels, 'me')
    expect(g.map((x) => x.gen)).toEqual([-2, -1, 0])
  })
})

describe('view modes', () => {
  const g = indexGraph(persons, rels)
  it('ancestors, descendants and parental lines', () => {
    expect([...visibleSet(g, 'me', 'ancestors', new Set())].sort()).toEqual(['f', 'gf', 'gm', 'm', 'me'])
    expect([...visibleSet(g, 'me', 'paternal', new Set())].sort()).toEqual(['f', 'gf', 'gm', 'me'])
    expect([...visibleSet(g, 'me', 'maternal', new Set())].sort()).toEqual(['m', 'me'])
    expect(visibleSet(g, 'gf', 'descendants', new Set()).has('loose')).toBe(true)
  })
  it('collapsing a branch hides its descendants only', () => {
    const v = visibleSet(g, 'me', 'all', new Set(['u']))
    expect(v.has('loose')).toBe(false)
    expect(v.has('u')).toBe(true)
  })
  it('ancestor traversal follows recorded parents only', () => {
    expect(ancestorsOf(g, 'loose').has('gm2')).toBe(true)
    expect(ancestorsOf(g, 'gf').size).toBe(0)
  })
})

describe('approximate and incomplete dates', () => {
  it('formats without inventing information', () => {
    expect(fmtDate(1920, null, null, 'about')).toBe('c. 1920')
    expect(fmtDate(1900, null, null, 'before')).toBe('before 1900')
    expect(fmtDate(1920, null, null, 'between', 1925)).toBe('1920–1925')
    expect(fmtDate(1920, 3, 12, 'exact')).toBe('12 Mar 1920')
    expect(fmtDate(null)).toBe('')
    expect(lifespan({ living_status: 'deceased' })).toBe('Deceased')
    expect(lifespan({ living_status: 'unknown' })).toBe('Living status unknown')
  })
})

const GED = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Yusuf /Kassim/
1 SEX M
1 BIRT
2 DATE ABT 1920
2 PLAC Slave Island, Colombo
1 DEAT
2 DATE 12 MAR 1990
1 NOTE Tailor in Colombo,
2 CONC  later in Kandy
1 SOUR @S1@
2 PAGE Entry 431
1 FAMS @F1@
0 @I2@ INDI
1 NAME Fatima /Kassim/
1 SEX F
1 FAMS @F1@
0 @I3@ INDI
1 NAME Rauf /Kassim/
1 SEX M
1 BIRT
2 DATE BET 1950 AND 1955
1 FAMC @F1@
2 PEDI adopted
1 OBJE
2 FILE https://example.com/photo.jpg
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
0 @S1@ SOUR
1 TITL Colombo birth register
0 TRLR`

describe('GEDCOM', () => {
  it('parses people, families, dates, sources and adoption', () => {
    const g = parseGedcom(GED)
    expect(g.errors).toEqual([])
    expect(g.version).toBe('5.5.1')
    expect(g.people).toHaveLength(3)
    const y = g.people[0]
    expect(y).toMatchObject({ given_name: 'Yusuf', surname: 'Kassim', gender: 'male', deceased: true, birth: { year: 1920, qual: 'about' }, death: { year: 1990, month: 3, day: 12 } })
    expect(y.notes).toBe('Tailor in Colombo, later in Kandy')
    expect(g.people[2].birth).toMatchObject({ year: 1950, qual: 'between', year_to: 1955 })
    expect(g.relationships).toContainEqual({ a: 'I1', b: 'I3', kind: 'parent_of', subtype: 'adoptive' })
    expect(g.relationships).toContainEqual({ a: 'I1', b: 'I2', kind: 'spouse_of', subtype: 'spouse' })
    expect(g.sources[0].title).toBe('Colombo birth register')
  })
  it('never fetches media and reports unsupported records', () => {
    const g = parseGedcom(GED)
    expect(Object.keys(g.unsupported).join(' ')).toContain('INDI.OBJE')
  })
  it('rejects malformed files, broken references and ancestry cycles', () => {
    expect(parseGedcom('this is not gedcom').errors.length).toBeGreaterThan(0)
    expect(parseGedcom('0 HEAD\n0 @F1@ FAM\n1 HUSB @I9@\n0 TRLR').errors.join(' ')).toMatch(/not in the file/)
    const cyc = parseGedcom('0 HEAD\n0 @I1@ INDI\n1 NAME A\n0 @I2@ INDI\n1 NAME B\n0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n0 @F2@ FAM\n1 HUSB @I2@\n1 CHIL @I1@\n0 TRLR')
    expect(cyc.errors.join(' ')).toMatch(/cycle/)
    expect(findCycle([{ a: 'x', b: 'y', kind: 'parent_of' }])).toBe(false)
  })
  it('detects duplicates and requires explicit resolution (no silent merge)', () => {
    const g = parseGedcom(GED)
    const dups = findDuplicates(g.people, [P('e1', 'Yusuf', { birth_year: 1921 })])
    expect(Object.keys(dups)).toEqual(['I1'])
    const asNew = toPayload(g, {})
    expect(asNew.persons[0]).toMatchObject({ ref: 'I1', given_name: 'Yusuf', deceased: true })
    const reused = toPayload(g, { I1: 'e1' })
    expect(reused.persons[0]).toEqual({ ref: 'I1', existing: 'e1' })
    expect(reused.citations).toEqual([{ source: 'S1', person: 'I1', note: 'Entry 431' }])
  })
  it('treats imported text as data (no claims or consent fields are produced)', () => {
    const g = parseGedcom(GED.replace('1 SEX M', '1 SEX M\n1 _CLAIM user-123\n1 _CONSENT yes'))
    const json = JSON.stringify(toPayload(g, {}))
    expect(json).not.toMatch(/claim|consent|linked_user|discoverable/i)
  })
  it('exports GEDCOM 5.5.1 with living people as names only, and round-trips', () => {
    const d: ExportData = {
      tree: { name: 'Kassim', description: null }, exported_at: '', deceased_only: false,
      persons: [
        { id: 'a', given_name: 'Yusuf', surname: 'Kassim', gender: 'male', living_status: 'deceased', birth_year: 1920, birth_qual: 'about', death_year: 1990 },
        { id: 'b', given_name: 'Rauf', surname: 'Kassim', gender: 'male', living_status: 'living', private: true },
        { id: 'c', given_name: 'Private', living_status: 'living', private: true },
      ],
      relationships: [{ a: 'a', b: 'b', kind: 'parent_of', subtype: 'biological', status: 'family_confirmed', start_year: null, end_year: null }],
      unsupported: { sibling_or_other: 0 }, sources: [], citations: [],
    }
    const text = writeGedcom(d)
    expect(text).toContain('2 VERS 5.5.1')
    expect(text).toContain('2 DATE ABT 1920')
    expect(text).not.toMatch(/Rauf[\s\S]*BIRT/)
    const back = parseGedcom(text)
    expect(back.errors).toEqual([])
    expect(back.people.map((p) => p.given_name)).toEqual(['Yusuf', 'Rauf', 'Private'])
    expect(back.relationships).toContainEqual({ a: 'I1', b: 'I2', kind: 'parent_of', subtype: 'biological' })
  })
})
