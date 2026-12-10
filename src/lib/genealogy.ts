import type { DateQual, Person, Relationship, ViewMode } from '@/services/roots'

/**
 * Presentation helpers for Kita Roots. Layout positions are derived from explicit relationship
 * records every time; they are never stored as, or used to infer, relationships.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "12 Mar 1920", "c. 1920", "before 1900", "1920–1925", or "" when unknown. Never invents a date. */
export function fmtDate(year?: number | null, month?: number | null, day?: number | null, qual?: DateQual | null, yearTo?: number | null) {
  if (!year) return ''
  const base = `${day && month ? `${day} ` : ''}${month ? `${MONTHS[month - 1]} ` : ''}${year}`
  switch (qual) {
    case 'about':
      return `c. ${year}`
    case 'before':
      return `before ${year}`
    case 'after':
      return `after ${year}`
    case 'between':
      return yearTo ? `${year}–${yearTo}` : `c. ${year}`
    default:
      return base
  }
}

export function lifespan(p: Partial<Person>) {
  const b = fmtDate(p.birth_year, p.birth_month, p.birth_day, p.birth_qual, p.birth_year_to)
  const d = fmtDate(p.death_year, p.death_month, p.death_day, p.death_qual, p.death_year_to)
  if (p.living_status === 'deceased') return b || d ? `${b || '?'} – ${d || '?'}` : 'Deceased'
  return b ? `b. ${b}` : p.living_status === 'living' ? 'Living' : 'Living status unknown'
}

export const fullName = (p: Partial<Person> | null | undefined) => (p ? [p.given_name, p.middle_names, p.surname].filter(Boolean).join(' ') : '')
export const initials = (p: Partial<Person>) => ((p.given_name?.[0] ?? '') + (p.surname?.[0] ?? '')).toUpperCase() || '·'

export const STATUS_LABEL: Record<string, string> = {
  unconfirmed: 'Unconfirmed',
  family_confirmed: 'Family-confirmed',
  document_supported: 'Document-supported',
  disputed: 'Disputed',
}
export const SUBTYPE_LABEL: Record<string, string> = {
  biological: 'Biological',
  adoptive: 'Adoptive',
  step: 'Step',
  foster: 'Foster',
  guardian: 'Guardian',
  spouse: 'Spouse',
  former_spouse: 'Former spouse',
  full: 'Full siblings',
  half: 'Half-siblings',
  unspecified: 'Siblings (parents not recorded)',
  other: 'Other',
}

// ------------------------------------------------------------------ graph index
export type Graph = {
  byId: Map<string, Person>
  parents: Map<string, Relationship[]>
  children: Map<string, Relationship[]>
  spouses: Map<string, Relationship[]>
  siblings: Map<string, Relationship[]>
  others: Map<string, Relationship[]>
}

const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const a = m.get(k)
  if (a) a.push(v)
  else m.set(k, [v])
}

export function indexGraph(persons: Person[], rels: Relationship[]): Graph {
  const g: Graph = { byId: new Map(persons.map((p) => [p.id, p])), parents: new Map(), children: new Map(), spouses: new Map(), siblings: new Map(), others: new Map() }
  for (const r of rels) {
    if (!g.byId.has(r.a) || !g.byId.has(r.b)) continue
    if (r.kind === 'parent_of') {
      push(g.parents, r.b, r)
      push(g.children, r.a, r)
    } else {
      const m = r.kind === 'spouse_of' ? g.spouses : r.kind === 'sibling_of' ? g.siblings : g.others
      push(m, r.a, r)
      push(m, r.b, r)
    }
  }
  return g
}

const other = (r: Relationship, id: string) => (r.a === id ? r.b : r.a)

/** Ancestors (parent_of edges only, any subtype unless `biologicalOnly`). Excludes disputed edges when asked. */
export function ancestorsOf(g: Graph, id: string, opts: { via?: 'father' | 'mother'; skipDisputed?: boolean } = {}) {
  const out = new Set<string>()
  const walk = (x: string, first: boolean) => {
    for (const r of g.parents.get(x) ?? []) {
      if (opts.skipDisputed && r.status === 'disputed') continue
      if (first && opts.via) {
        const gender = g.byId.get(r.a)?.gender
        if ((opts.via === 'father' && gender !== 'male') || (opts.via === 'mother' && gender !== 'female')) continue
      }
      if (out.has(r.a)) continue
      out.add(r.a)
      walk(r.a, false)
    }
  }
  walk(id, true)
  return out
}

export function descendantsOf(g: Graph, id: string) {
  const out = new Set<string>()
  const walk = (x: string) => {
    for (const r of g.children.get(x) ?? []) {
      if (out.has(r.b)) continue
      out.add(r.b)
      walk(r.b)
    }
  }
  walk(id)
  return out
}

/** People shown for a view mode around a focus person, minus collapsed branches. */
export function visibleSet(g: Graph, focus: string | null, mode: ViewMode, collapsed: Set<string>) {
  let ids: Set<string>
  if (!focus || !g.byId.has(focus) || mode === 'all') ids = new Set(g.byId.keys())
  else if (mode === 'ancestors') ids = new Set([focus, ...ancestorsOf(g, focus)])
  else if (mode === 'paternal') ids = new Set([focus, ...ancestorsOf(g, focus, { via: 'father' })])
  else if (mode === 'maternal') ids = new Set([focus, ...ancestorsOf(g, focus, { via: 'mother' })])
  else {
    ids = new Set([focus, ...descendantsOf(g, focus)])
    for (const x of [...ids]) for (const r of g.spouses.get(x) ?? []) ids.add(other(r, x))
  }
  if (mode === 'ancestors' || mode === 'paternal' || mode === 'maternal') {
    // Keep spouses who are both shown (already ancestors); nothing else is added.
  }
  for (const c of collapsed) {
    if (!ids.has(c)) continue
    for (const d of descendantsOf(g, c)) if (d !== focus) ids.delete(d)
  }
  return ids
}

/** Simple presentation label of a direct relation to the focus (the server calculator is authoritative). */
export function directRelation(g: Graph, focus: string, id: string): string | null {
  if (focus === id) return 'Selected'
  for (const r of g.parents.get(focus) ?? []) if (r.a === id) return r.subtype === 'biological' ? 'Parent' : `${SUBTYPE_LABEL[r.subtype]} parent`
  for (const r of g.children.get(focus) ?? []) if (r.b === id) return r.subtype === 'biological' ? 'Child' : `${SUBTYPE_LABEL[r.subtype]} child`
  for (const r of g.spouses.get(focus) ?? []) if (other(r, focus) === id) return r.subtype === 'former_spouse' ? 'Former spouse' : 'Spouse'
  for (const r of g.siblings.get(focus) ?? []) if (other(r, focus) === id) return 'Sibling'
  const myParents = new Set((g.parents.get(focus) ?? []).map((r) => r.a))
  if ((g.parents.get(id) ?? []).some((r) => myParents.has(r.a))) return 'Sibling'
  if (ancestorsOf(g, focus).has(id)) return 'Ancestor'
  if (descendantsOf(g, focus).has(id)) return 'Descendant'
  return null
}

// ------------------------------------------------------------------ layout
export type LayoutNode = { id: string; kind: 'person' | 'union'; x: number; y: number; gen: number; person?: Person }
export type LayoutEdge = { id: string; source: string; target: string; kind: 'parent' | 'spouse' | 'sibling' | 'other'; subtype: string; status: string; relIds: string[]; label?: string | null }
export type Layout = { nodes: LayoutNode[]; edges: LayoutEdge[]; generations: { gen: number; pos: number }[] }

export const CARD_W = 220
export const CARD_H = 118
const GAP_X = 56
const GAP_Y = 130

/**
 * Genealogy-aware automatic layout: generations from explicit parent records (relative to the focus),
 * couples kept adjacent, children ordered under their parents (barycentre sweeps), and a small union
 * node per parent couple so children of different relationships stay distinct. Single parents and
 * unknown parents are drawn as recorded — nothing is invented.
 */
export function layoutTree(persons: Person[], rels: Relationship[], opts: { focus?: string | null; orientation?: 'vertical' | 'horizontal'; visible?: Set<string> } = {}): Layout {
  const vis = opts.visible ?? new Set(persons.map((p) => p.id))
  const ps = persons.filter((p) => vis.has(p.id))
  const g = indexGraph(ps, rels)
  const gen = new Map<string, number>()
  // BFS from the focus first, then every remaining component from its first member.
  const order = [...(opts.focus && g.byId.has(opts.focus) ? [opts.focus] : []), ...ps.map((p) => p.id)]
  for (const start of order) {
    if (gen.has(start)) continue
    gen.set(start, 0)
    const q = [start]
    while (q.length) {
      const x = q.shift()!
      const gx = gen.get(x)!
      const nb: [string, number][] = [
        ...(g.parents.get(x) ?? []).map((r) => [r.a, gx - 1] as [string, number]),
        ...(g.children.get(x) ?? []).map((r) => [r.b, gx + 1] as [string, number]),
        ...(g.spouses.get(x) ?? []).map((r) => [other(r, x), gx] as [string, number]),
        ...(g.siblings.get(x) ?? []).map((r) => [other(r, x), gx] as [string, number]),
        ...(g.others.get(x) ?? []).map((r) => [other(r, x), gx] as [string, number]),
      ]
      for (const [y, gy] of nb) {
        if (gen.has(y)) continue
        gen.set(y, gy)
        q.push(y)
      }
    }
  }
  const gens = [...new Set(gen.values())].sort((a, b) => a - b)
  const rows = new Map<number, string[]>(gens.map((k) => [k, []]))
  for (const p of ps) rows.get(gen.get(p.id)!)!.push(p.id)

  // Couples adjacent within a row.
  const coupleSort = (row: string[]) => {
    const out: string[] = []
    const seen = new Set<string>()
    for (const id of row) {
      if (seen.has(id)) continue
      out.push(id)
      seen.add(id)
      for (const r of g.spouses.get(id) ?? []) {
        const s = other(r, id)
        if (!seen.has(s) && row.includes(s)) {
          out.push(s)
          seen.add(s)
        }
      }
    }
    return out
  }
  const idx = new Map<string, number>()
  const reindex = (row: string[]) => row.forEach((id, i) => idx.set(id, i))
  for (const k of gens) {
    rows.set(k, coupleSort(rows.get(k)!))
    reindex(rows.get(k)!)
  }
  const bary = (id: string, dir: 'up' | 'down') => {
    const rs = dir === 'up' ? (g.parents.get(id) ?? []).map((r) => r.a) : (g.children.get(id) ?? []).map((r) => r.b)
    const xs = rs.filter((x) => idx.has(x)).map((x) => idx.get(x)!)
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : idx.get(id)!
  }
  for (let sweep = 0; sweep < 4; sweep++) {
    const seq = sweep % 2 === 0 ? gens.slice(1) : gens.slice(0, -1).reverse()
    for (const k of seq) {
      const row = rows.get(k)!
      const score = new Map(row.map((id) => [id, bary(id, sweep % 2 === 0 ? 'up' : 'down')]))
      // A couple moves as one unit.
      const units: string[][] = []
      for (const id of row) {
        const last = units[units.length - 1]
        if (last && (g.spouses.get(id) ?? []).some((r) => last.includes(other(r, id)))) last.push(id)
        else units.push([id])
      }
      units.sort((a, b) => avg(a.map((x) => score.get(x)!)) - avg(b.map((x) => score.get(x)!)))
      rows.set(k, units.flat())
      reindex(rows.get(k)!)
    }
  }

  // Coordinates: place each row left-to-right, nudged towards the centre of each person's parents.
  const x = new Map<string, number>()
  const step = CARD_W + GAP_X
  for (const k of gens) {
    let cursor = -Infinity
    for (const id of rows.get(k)!) {
      const par = (g.parents.get(id) ?? []).map((r) => r.a).filter((p) => x.has(p))
      const want = par.length ? avg(par.map((p) => x.get(p)!)) : cursor === -Infinity ? 0 : cursor + step
      const pos = Math.max(want, cursor + step)
      x.set(id, pos)
      cursor = pos
    }
  }
  // Centre each row's block around its parents' block for a balanced canvas.
  const minGen = gens[0] ?? 0
  const nodes: LayoutNode[] = ps.map((p) => {
    const gx = x.get(p.id) ?? 0
    const gy = (gen.get(p.id)! - minGen) * (CARD_H + GAP_Y)
    return { id: p.id, kind: 'person', gen: gen.get(p.id)!, person: p, ...(opts.orientation === 'horizontal' ? { x: gy * 1.6, y: gx * 0.62 } : { x: gx, y: gy }) }
  })
  const pos = new Map(nodes.map((n) => [n.id, n]))

  // Edges: one union node per recorded parent pair; single parents link directly.
  const edges: LayoutEdge[] = []
  const unions = new Map<string, { parents: string[]; rels: Relationship[] }>()
  for (const p of ps) {
    const pr = g.parents.get(p.id) ?? []
    if (pr.length >= 2) {
      const key = pr.map((r) => r.a).sort().join('+')
      const u = unions.get(key) ?? { parents: pr.map((r) => r.a).sort(), rels: [] }
      u.rels.push(...pr)
      unions.set(key, u)
    } else {
      for (const r of pr) edges.push({ id: r.id, source: r.a, target: r.b, kind: 'parent', subtype: r.subtype, status: r.status, relIds: [r.id] })
    }
  }
  for (const [key, u] of unions) {
    const ps2 = u.parents.map((id) => pos.get(id)!).filter(Boolean)
    if (!ps2.length) continue
    const ux = avg(ps2.map((n) => n.x)) + CARD_W / 2
    const uy = avg(ps2.map((n) => n.y)) + CARD_H / 2
    const uid = `u:${key}`
    nodes.push({ id: uid, kind: 'union', gen: ps2[0].gen, ...(opts.orientation === 'horizontal' ? { x: ux + CARD_W * 0.55, y: uy } : { x: ux, y: uy + CARD_H * 0.75 }) })
    for (const pid of u.parents) {
      const spouseRel = (g.spouses.get(pid) ?? []).find((r) => u.parents.includes(other(r, pid)))
      edges.push({ id: `${uid}:${pid}`, source: pid, target: uid, kind: 'spouse', subtype: spouseRel?.subtype ?? 'spouse', status: spouseRel?.status ?? 'unconfirmed', relIds: spouseRel ? [spouseRel.id] : [] })
    }
    const byChild = new Map<string, Relationship[]>()
    for (const r of u.rels) push(byChild, r.b, r)
    for (const [child, rs] of byChild) {
      const worst = rs.find((r) => r.status === 'disputed') ?? rs.find((r) => r.status === 'unconfirmed') ?? rs[0]
      const sub = rs.every((r) => r.subtype === rs[0].subtype) ? rs[0].subtype : 'mixed'
      edges.push({ id: `${uid}>${child}`, source: uid, target: child, kind: 'parent', subtype: sub, status: worst.status, relIds: rs.map((r) => r.id) })
    }
  }
  // Spouses without children together, siblings and other recorded relationships.
  const done = new Set(edges.flatMap((e) => e.relIds))
  for (const r of rels) {
    if (done.has(r.id) || r.kind === 'parent_of' || !pos.has(r.a) || !pos.has(r.b)) continue
    edges.push({ id: r.id, source: r.a, target: r.b, kind: r.kind === 'spouse_of' ? 'spouse' : r.kind === 'sibling_of' ? 'sibling' : 'other', subtype: r.subtype, status: r.status, relIds: [r.id], label: r.label })
  }
  const generations = gens.map((k) => ({ gen: k, pos: (k - minGen) * (CARD_H + GAP_Y) }))
  return { nodes, edges, generations }
}

function avg(xs: number[]) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0
}

/** "Grandparents", "Parents", "Selected generation", "Children", "+3 generations". */
export function generationLabel(gen: number) {
  const names: Record<number, string> = { [-3]: 'Great-grandparents', [-2]: 'Grandparents', [-1]: 'Parents', 0: 'Selected generation', 1: 'Children', 2: 'Grandchildren', 3: 'Great-grandchildren' }
  return names[gen] ?? `${gen > 0 ? '+' : '−'}${Math.abs(gen)} generations`
}

/** Generations listed top-down for the accessible list view. */
export function groupByGeneration(persons: Person[], rels: Relationship[], focus: string | null) {
  const l = layoutTree(persons, rels, { focus })
  const groups = new Map<number, Person[]>()
  for (const n of l.nodes) if (n.person) push(groups, n.gen, n.person)
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([gen, people]) => ({ gen, people: people.sort((a, b) => (a.birth_year ?? 9999) - (b.birth_year ?? 9999)) }))
}
