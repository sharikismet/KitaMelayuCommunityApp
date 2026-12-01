import type { DateQual, ExportData, ImportPayload, Person } from '@/services/roots'

/**
 * GEDCOM 5.5.1 (and common GEDCOM 7) import/export for Kita Roots.
 * Imported text is untrusted data: it is parsed as plain strings only — nothing is executed, rendered
 * as HTML, or fetched (media links in OBJE/FILE records are reported as unsupported, never loaded).
 * Account claims, consent and verification are never imported. The server re-validates everything.
 */

export const GEDCOM_MAX_BYTES = 5 * 1024 * 1024
export const GEDCOM_MAX_PEOPLE = 3000

type Line = { level: number; xref?: string; tag: string; value: string; children: Line[]; lineNo: number }

export type GedDate = { year?: number; month?: number; day?: number; qual?: DateQual; year_to?: number }
export type GedPerson = {
  ref: string
  given_name: string
  surname?: string
  middle_names?: string
  alt_names: string[]
  gender?: 'female' | 'male' | 'other'
  birth?: GedDate
  birth_place?: string
  death?: GedDate
  death_place?: string
  burial_place?: string
  deceased: boolean
  occupation?: string
  education?: string
  notes?: string
  sources: { source: string; note?: string }[]
  famc: { fam: string; pedi?: string }[]
}
export type GedFamily = { ref: string; husb?: string; wife?: string; children: string[]; divorced: boolean }
export type GedSource = { ref: string; title: string; citation?: string }
export type ParsedGedcom = {
  version: string
  people: GedPerson[]
  families: GedFamily[]
  sources: GedSource[]
  relationships: { a: string; b: string; kind: 'parent_of' | 'spouse_of'; subtype: string }[]
  errors: string[]
  warnings: string[]
  unsupported: Record<string, number>
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const SUPPORTED_INDI = new Set(['NAME', 'SEX', 'BIRT', 'DEAT', 'BURI', 'OCCU', 'EDUC', 'NOTE', 'SNOTE', 'SOUR', 'FAMC', 'FAMS', 'CHAN', 'RIN', 'UID', '_UID'])
const SUPPORTED_FAM = new Set(['HUSB', 'WIFE', 'CHIL', 'MARR', 'DIV', 'CHAN', 'RIN', 'UID', '_UID', 'NOTE', 'SOUR'])

const clean = (s: string | undefined, max = 400) =>
  (s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max) || undefined

/** Turns an xref like "@I12@" into a safe reference ("I12"). */
const refOf = (x: string) => x.replace(/@/g, '').replace(/[^A-Za-z0-9_:.-]/g, '_').slice(0, 40)

export function parseGedDate(raw?: string): GedDate | undefined {
  if (!raw) return undefined
  const s = raw.toUpperCase().replace(/\s+/g, ' ').trim()
  const one = (t: string): GedDate | undefined => {
    const m = t.match(/^(?:(\d{1,2}) )?(?:([A-Z]{3}) )?(\d{3,4})$/)
    if (!m) return undefined
    const month = m[2] ? MONTHS.indexOf(m[2]) + 1 : undefined
    return { day: m[1] && month ? Number(m[1]) : undefined, month: month || undefined, year: Number(m[3]) }
  }
  let m = s.match(/^(?:BET|FROM) (.+?) (?:AND|TO) (.+)$/)
  if (m) {
    const a = one(m[1]), b = one(m[2])
    return a ? { year: a.year, qual: 'between', year_to: b?.year } : undefined
  }
  m = s.match(/^(ABT|EST|CAL|BEF|AFT|FROM|TO) (.+)$/)
  if (m) {
    const d = one(m[2])
    if (!d) return undefined
    const q: DateQual = m[1] === 'BEF' || m[1] === 'TO' ? 'before' : m[1] === 'AFT' || m[1] === 'FROM' ? 'after' : 'about'
    return { year: d.year, qual: q }
  }
  const d = one(s)
  return d ? { ...d, qual: 'exact' } : undefined
}

export function formatGedDate(year?: number | null, month?: number | null, day?: number | null, qual?: DateQual | null, yearTo?: number | null) {
  if (!year) return undefined
  const exact = `${day && month ? `${day} ` : ''}${month ? `${MONTHS[month - 1]} ` : ''}${year}`
  if (qual === 'about') return `ABT ${year}`
  if (qual === 'before') return `BEF ${year}`
  if (qual === 'after') return `AFT ${year}`
  if (qual === 'between' && yearTo) return `BET ${year} AND ${yearTo}`
  return exact
}

function lines(text: string, errors: string[]): Line[] {
  const roots: Line[] = []
  const stack: Line[] = []
  const rows = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
  rows.forEach((raw, i) => {
    if (!raw.trim()) return
    const m = raw.match(/^\s*(\d{1,2})\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$/)
    if (!m) {
      if (errors.length < 25) errors.push(`Line ${i + 1} is not valid GEDCOM.`)
      return
    }
    const ln: Line = { level: Number(m[1]), xref: m[2], tag: m[3].toUpperCase(), value: m[4] ?? '', children: [], lineNo: i + 1 }
    if (ln.tag === 'CONT' || ln.tag === 'CONC') {
      const parent = stack[ln.level - 1]
      if (parent) parent.value += (ln.tag === 'CONT' ? '\n' : '') + ln.value
      return
    }
    while (stack.length > ln.level) stack.pop()
    if (ln.level === 0) roots.push(ln)
    else if (stack[ln.level - 1]) stack[ln.level - 1].children.push(ln)
    else if (errors.length < 25) errors.push(`Line ${i + 1} skips a level.`)
    stack[ln.level] = ln
  })
  return roots
}

const child = (l: Line, tag: string) => l.children.find((c) => c.tag === tag)
const childVal = (l: Line | undefined, tag: string) => (l ? clean(child(l, tag)?.value) : undefined)

export function parseGedcom(text: string): ParsedGedcom {
  const errors: string[] = []
  const warnings: string[] = []
  const unsupported: Record<string, number> = {}
  const out: ParsedGedcom = { version: 'unknown', people: [], families: [], sources: [], relationships: [], errors, warnings, unsupported }
  if (new Blob([text]).size > GEDCOM_MAX_BYTES) {
    errors.push('The file is larger than 5 MB.')
    return out
  }
  const roots = lines(text, errors)
  const head = roots.find((r) => r.tag === 'HEAD')
  if (!head) errors.push('The file has no GEDCOM header (HEAD).')
  out.version = childVal(head && child(head, 'GEDC'), 'VERS') ?? 'unknown'
  if (!roots.some((r) => r.tag === 'TRLR')) warnings.push('The file has no trailer (TRLR); it may be truncated.')
  const notes = new Map<string, string>()
  for (const r of roots) if ((r.tag === 'NOTE' || r.tag === 'SNOTE') && r.xref) notes.set(r.xref, clean(r.value, 8000) ?? '')
  const note = (l: Line) => (l.value.startsWith('@') ? notes.get(l.value.trim()) : clean(l.value, 8000))
  const bump = (tag: string) => (unsupported[tag] = (unsupported[tag] ?? 0) + 1)

  for (const r of roots) {
    if (r.tag === 'INDI' && r.xref) {
      if (out.people.length >= GEDCOM_MAX_PEOPLE) {
        if (!errors.some((e) => e.startsWith('More than'))) errors.push(`More than ${GEDCOM_MAX_PEOPLE} individuals: split the file before importing.`)
        continue
      }
      const names = r.children.filter((c) => c.tag === 'NAME')
      const first = names[0]
      const raw = first?.value ?? ''
      const sm = raw.match(/\/([^/]*)\//)
      const given = clean(childVal(first, 'GIVN') ?? raw.replace(/\/[^/]*\//, '').trim(), 80)
      const surname = clean(childVal(first, 'SURN') ?? sm?.[1], 80)
      const parts = (given ?? '').split(/\s+/)
      const sex = clean(child(r, 'SEX')?.value)?.toUpperCase()
      const birt = child(r, 'BIRT'), deat = child(r, 'DEAT'), buri = child(r, 'BURI')
      const p: GedPerson = {
        ref: refOf(r.xref),
        given_name: parts[0] || 'Unknown',
        middle_names: parts.slice(1).join(' ') || undefined,
        surname,
        alt_names: names.slice(1).map((n) => clean(n.value.replace(/\//g, ''), 120)).filter(Boolean) as string[],
        gender: sex === 'F' ? 'female' : sex === 'M' ? 'male' : sex === 'X' ? 'other' : undefined,
        birth: parseGedDate(childVal(birt, 'DATE')),
        birth_place: clean(childVal(birt, 'PLAC'), 160),
        death: parseGedDate(childVal(deat, 'DATE')),
        death_place: clean(childVal(deat, 'PLAC'), 160),
        burial_place: clean(childVal(buri, 'PLAC'), 160),
        deceased: !!deat || !!buri,
        occupation: clean(child(r, 'OCCU')?.value, 160),
        education: clean(child(r, 'EDUC')?.value, 160),
        notes: r.children.filter((c) => c.tag === 'NOTE' || c.tag === 'SNOTE').map(note).filter(Boolean).join('\n\n').slice(0, 8000) || undefined,
        sources: r.children.filter((c) => c.tag === 'SOUR' && c.value.startsWith('@')).map((c) => ({ source: refOf(c.value), note: childVal(c, 'PAGE') })),
        famc: r.children.filter((c) => c.tag === 'FAMC').map((c) => ({ fam: refOf(c.value), pedi: childVal(c, 'PEDI')?.toLowerCase() })),
      }
      if (childVal(birt, 'DATE') && !p.birth) warnings.push(`Unrecognised birth date for ${p.given_name}: “${childVal(birt, 'DATE')}”.`)
      for (const c of r.children) if (!SUPPORTED_INDI.has(c.tag)) bump(`INDI.${c.tag}`)
      out.people.push(p)
    } else if (r.tag === 'FAM' && r.xref) {
      out.families.push({
        ref: refOf(r.xref),
        husb: child(r, 'HUSB')?.value ? refOf(child(r, 'HUSB')!.value) : undefined,
        wife: child(r, 'WIFE')?.value ? refOf(child(r, 'WIFE')!.value) : undefined,
        children: r.children.filter((c) => c.tag === 'CHIL').map((c) => refOf(c.value)),
        divorced: !!child(r, 'DIV'),
      })
      for (const c of r.children) if (!SUPPORTED_FAM.has(c.tag)) bump(`FAM.${c.tag}`)
    } else if (r.tag === 'SOUR' && r.xref) {
      out.sources.push({ ref: refOf(r.xref), title: clean(childVal(r, 'TITL') ?? r.value, 200) ?? 'Untitled source', citation: clean([childVal(r, 'AUTH'), childVal(r, 'PUBL')].filter(Boolean).join(' · '), 2000) })
    } else if (!['HEAD', 'TRLR', 'NOTE', 'SNOTE', 'SUBM'].includes(r.tag)) {
      bump(r.tag === 'OBJE' ? 'OBJE (media links are never downloaded)' : r.tag)
    }
  }

  const ids = new Set(out.people.map((p) => p.ref))
  const seenRel = new Set<string>()
  const addRel = (a: string, b: string, kind: 'parent_of' | 'spouse_of', subtype: string) => {
    const key = kind === 'spouse_of' ? [kind, ...[a, b].sort()].join(':') : `${kind}:${a}:${b}`
    if (seenRel.has(key)) return
    seenRel.add(key)
    out.relationships.push({ a, b, kind, subtype })
  }
  for (const f of out.families) {
    const parents = [f.husb, f.wife].filter(Boolean) as string[]
    for (const x of [...parents, ...f.children]) if (!ids.has(x)) errors.push(`Family ${f.ref} refers to an individual that is not in the file (${x}).`)
    if (f.husb && f.wife && ids.has(f.husb) && ids.has(f.wife)) addRel(f.husb, f.wife, 'spouse_of', f.divorced ? 'former_spouse' : 'spouse')
    for (const c of f.children) {
      if (!ids.has(c)) continue
      const pedi = out.people.find((p) => p.ref === c)?.famc.find((x) => x.fam === f.ref)?.pedi
      const subtype = pedi === 'adopted' ? 'adoptive' : pedi === 'foster' ? 'foster' : pedi === 'step' ? 'step' : 'biological'
      for (const par of parents) if (ids.has(par)) {
        if (par === c) errors.push(`${c} is recorded as their own parent.`)
        else addRel(par, c, 'parent_of', subtype)
      }
    }
  }
  if (findCycle(out.relationships)) errors.push('The file records someone as their own ancestor (an ancestry cycle).')
  const srcIds = new Set(out.sources.map((s) => s.ref))
  for (const p of out.people) p.sources = p.sources.filter((s) => srcIds.has(s.source))
  if (!out.people.length && !errors.length) errors.push('The file contains no individuals.')
  return out
}

export function findCycle(rels: { a: string; b: string; kind: string }[]) {
  const kids = new Map<string, string[]>()
  for (const r of rels) if (r.kind === 'parent_of') kids.set(r.a, [...(kids.get(r.a) ?? []), r.b])
  const state = new Map<string, 1 | 2>()
  const visit = (n: string): boolean => {
    state.set(n, 1)
    for (const c of kids.get(n) ?? []) {
      const s = state.get(c)
      if (s === 1) return true
      if (!s && visit(c)) return true
    }
    state.set(n, 2)
    return false
  }
  for (const n of kids.keys()) if (!state.get(n) && visit(n)) return true
  return false
}

const norm = (s?: string | null) => (s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1')

/** Possible duplicates of existing records: same normalised given name and surname, birth years within two. */
export function findDuplicates(people: GedPerson[], existing: Person[]) {
  const out: Record<string, Person[]> = {}
  for (const p of people) {
    const m = existing.filter(
      (e) => norm(e.given_name) === norm(p.given_name) && norm(e.surname) === norm(p.surname) && (!p.birth?.year || !e.birth_year || Math.abs(p.birth.year - e.birth_year) <= 2),
    )
    if (m.length) out[p.ref] = m
  }
  return out
}

/** Server payload. `resolution[ref]` = an existing record id to reuse, or absent to import as new. */
export function toPayload(g: ParsedGedcom, resolution: Record<string, string | undefined>): ImportPayload {
  return {
    persons: g.people.map((p) =>
      resolution[p.ref]
        ? { ref: p.ref, existing: resolution[p.ref] }
        : {
            ref: p.ref,
            given_name: p.given_name,
            middle_names: p.middle_names,
            surname: p.surname,
            alt_names: p.alt_names,
            gender: p.gender,
            birth_year: p.birth?.year,
            birth_month: p.birth?.month,
            birth_day: p.birth?.day,
            birth_qual: p.birth?.qual,
            birth_year_to: p.birth?.year_to,
            birth_place: p.birth_place,
            death_year: p.death?.year,
            death_month: p.death?.month,
            death_day: p.death?.day,
            death_qual: p.death?.qual,
            death_year_to: p.death?.year_to,
            death_place: p.death_place,
            burial_place: p.burial_place,
            occupation: p.occupation,
            education: p.education,
            notes: p.notes,
            deceased: p.deceased,
          },
    ),
    relationships: g.relationships,
    sources: g.sources.map((s) => ({ ref: s.ref, title: s.title, citation: s.citation ?? null, kind: 'other' })),
    citations: g.people.flatMap((p) => p.sources.map((s) => ({ source: s.source, person: p.ref, note: s.note ?? null }))),
  }
}

const esc = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/@/g, '@@')

/** GEDCOM 5.5.1 text for an authorised export. Living people arrive from the server with names only. */
export function writeGedcom(d: ExportData) {
  const out: string[] = ['0 HEAD', '1 SOUR KITA_ROOTS', '2 NAME Kita Roots', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8', `1 NOTE ${esc(`Exported from Kita Melayu${d.deceased_only ? ' (deceased records only)' : ''}. Living people are exported with names only.`)}`]
  const iid = new Map(d.persons.map((p, i) => [p.id, `@I${i + 1}@`]))
  const sid = new Map(d.sources.map((s, i) => [s.id, `@S${i + 1}@`]))
  // Families: one per parent set (children) and per spouse pair.
  const parentsOf = new Map<string, { id: string; subtype: string }[]>()
  for (const r of d.relationships) if (r.kind === 'parent_of') parentsOf.set(r.b, [...(parentsOf.get(r.b) ?? []), { id: r.a, subtype: r.subtype }])
  const fams = new Map<string, { parents: string[]; children: { id: string; subtype: string }[]; divorced: boolean }>()
  for (const [child, ps] of parentsOf) {
    const key = ps.map((p) => p.id).sort().join('+')
    const f = fams.get(key) ?? { parents: ps.map((p) => p.id).sort(), children: [], divorced: false }
    f.children.push({ id: child, subtype: ps[0].subtype })
    fams.set(key, f)
  }
  for (const r of d.relationships) if (r.kind === 'spouse_of') {
    const key = [r.a, r.b].sort().join('+')
    const f = fams.get(key) ?? { parents: [r.a, r.b].sort(), children: [], divorced: false }
    f.divorced = r.subtype === 'former_spouse'
    fams.set(key, f)
  }
  const famIds = [...fams.keys()]
  const fid = (k: string) => `@F${famIds.indexOf(k) + 1}@`
  const gender = new Map(d.persons.map((p) => [p.id, p.gender]))
  for (const p of d.persons) {
    out.push(`0 ${iid.get(p.id)} INDI`)
    out.push(`1 NAME ${esc([p.given_name, p.middle_names].filter(Boolean).join(' '))}${p.surname ? ` /${esc(p.surname)}/` : ''}`)
    if (p.gender) out.push(`1 SEX ${p.gender === 'female' ? 'F' : p.gender === 'male' ? 'M' : 'X'}`)
    if (!p.private) {
      const b = formatGedDate(p.birth_year, p.birth_month, p.birth_day, p.birth_qual, p.birth_year_to)
      if (b || p.birth_place) out.push('1 BIRT', ...(b ? [`2 DATE ${b}`] : []), ...(p.birth_place ? [`2 PLAC ${esc(p.birth_place)}`] : []))
      if (p.living_status === 'deceased') {
        const dd = formatGedDate(p.death_year, p.death_month, p.death_day, p.death_qual, p.death_year_to)
        out.push(dd || p.death_place ? '1 DEAT' : '1 DEAT Y', ...(dd ? [`2 DATE ${dd}`] : []), ...(p.death_place ? [`2 PLAC ${esc(p.death_place)}`] : []))
        if (p.burial_place) out.push('1 BURI', `2 PLAC ${esc(p.burial_place)}`)
      }
      if (p.occupation) out.push(`1 OCCU ${esc(p.occupation)}`)
      if (p.education) out.push(`1 EDUC ${esc(p.education)}`)
      if (p.notes) p.notes.split(/\r?\n/).forEach((t, i) => out.push(`${i === 0 ? '1 NOTE' : '2 CONT'} ${esc(t)}`))
    }
    for (const c of d.citations.filter((c) => c.person === p.id)) {
      out.push(`1 SOUR ${sid.get(c.source)}`)
      if (c.note) out.push(`2 PAGE ${esc(c.note)}`)
    }
    for (const [k, f] of fams) {
      if (f.parents.includes(p.id)) out.push(`1 FAMS ${fid(k)}`)
      const ch = f.children.find((c) => c.id === p.id)
      if (ch) {
        out.push(`1 FAMC ${fid(k)}`)
        if (ch.subtype !== 'biological') out.push(`2 PEDI ${ch.subtype === 'adoptive' ? 'adopted' : ch.subtype === 'foster' ? 'foster' : 'birth'}`)
      }
    }
  }
  for (const [k, f] of fams) {
    out.push(`0 ${fid(k)} FAM`)
    const [x, y] = f.parents
    const husb = [x, y].find((id) => id && gender.get(id) === 'male') ?? x
    const wife = [x, y].find((id) => id && id !== husb)
    if (husb) out.push(`1 HUSB ${iid.get(husb)}`)
    if (wife) out.push(`1 WIFE ${iid.get(wife)}`)
    for (const c of f.children) out.push(`1 CHIL ${iid.get(c.id)}`)
    if (f.divorced) out.push('1 DIV Y')
  }
  for (const s of d.sources) {
    out.push(`0 ${sid.get(s.id)} SOUR`, `1 TITL ${esc(s.title)}`)
    if (s.citation) out.push(`1 PUBL ${esc(s.citation)}`)
  }
  out.push('0 TRLR')
  return out.join('\n') + '\n'
}
