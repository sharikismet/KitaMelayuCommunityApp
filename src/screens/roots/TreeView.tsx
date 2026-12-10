import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  ArrowLeftRight, ArrowUpDown, Calculator, ChevronsDownUp, ChevronsUpDown, Crosshair, Eye, GitBranch, List, Maximize2, Minimize2, Network, Pencil, Plus, Search, Settings2, UserPlus, Users, X,
} from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives'
import { Sheet } from '@/components/ui/Sheet'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/asset'
import { directRelation, fullName, generationLabel, groupByGeneration, indexGraph, layoutTree, lifespan, visibleSet, ancestorsOf, descendantsOf, SUBTYPE_LABEL } from '@/lib/genealogy'
import { rootsService, type LayoutPrefs, type Person, type Relationship, type TreeData, type ViewMode, type AccountBranch } from '@/services/roots'
import { TreeCanvas } from './TreeCanvas'
import { BranchMatches } from './BranchMatches'
import { AddRelativeSheet, PersonForm, RelationshipSheet, type Relation } from './editors'
import { LifeBadge, PersonAvatar, RootsKeyed, StatusBadge, roleLabel } from './shared'

const MODES: [ViewMode, string][] = [
  ['all', 'Whole tree'],
  ['ancestors', 'Ancestors'],
  ['descendants', 'Descendants'],
  ['paternal', 'Paternal line'],
  ['maternal', 'Maternal line'],
]

export function TreeViewPage() {
  return (
    <RootsKeyed>
      <TreeView />
    </RootsKeyed>
  )
}

function TreeView() {
  const { treeId = '' } = useParams()
  const q = useAsync(() => rootsService.tree(treeId), [treeId])
  if (q.loading && !q.data) return (<><PageHeader title="Family tree" /><div className="p-6"><Skeleton className="h-[60vh]" /></div></>)
  if (q.error || !q.data) return (<><PageHeader title="Family tree" /><ErrorState message={q.error?.message} onRetry={q.reload} /></>)
  return <Builder data={q.data} reload={q.reload} />
}

function Builder({ data, reload }: { data: TreeData; reload: () => void }) {
  const nav = useNavigate()
  const { tree, persons, relationships: rels } = data
  const canEdit = tree.role !== 'viewer' && tree.status === 'active'
  const initial = data.layout ?? {}
  const me = persons.find((p) => p.is_me)?.id ?? tree.reference_person ?? persons[0]?.id ?? null
  const [orientation, setOrientation] = useState<'vertical' | 'horizontal'>(initial.orientation ?? 'vertical')
  const [mode, setMode] = useState<ViewMode>(initial.mode ?? 'all')
  const [view, setView] = useState<'tree' | 'list'>(initial.view ?? (typeof window !== 'undefined' && window.innerWidth < 640 && persons.length > 40 ? 'list' : 'tree'))
  const [focus, setFocus] = useState<string | null>(initial.focus && persons.some((p) => p.id === initial.focus) ? initial.focus : me)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set(initial.collapsed ?? []))
  const [selected, setSelected] = useState<string | null>(null)
  const [centre, setCentre] = useState<string | null>(null)
  const [fitKey, setFitKey] = useState(0)
  const [query, setQuery] = useState('')
  const [full, setFull] = useState(false)
  const [showLeads,setShowLeads]=useState(false)
  const [form, setForm] = useState<{ open: boolean; person: Person | null }>({ open: false, person: null })
  const [add, setAdd] = useState<{ relation: Relation; anchor: Person; existing?: boolean } | null>(null)
  const [relEdit, setRelEdit] = useState<Relationship | null>(null)
  const wrap = useRef<HTMLDivElement>(null)

  // Presentation preferences only — never relationship data.
  useEffect(() => {
    const prefs: LayoutPrefs = { orientation, mode, focus, view, collapsed: [...collapsed].slice(0, 100) }
    const t = window.setTimeout(() => {
      void rootsService.saveLayout(tree.id, prefs).catch(() => {})
    }, 800)
    return () => {
      window.clearTimeout(t)
    }
  }, [orientation, mode, focus, view, collapsed, tree.id])

  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) setFull(false)
    }
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      document.removeEventListener('fullscreenchange', onFs)
    }
  }, [])

  const graph = useMemo(() => indexGraph(persons, rels), [persons, rels])
  const visible = useMemo(() => visibleSet(graph, focus, mode, collapsed), [graph, focus, mode, collapsed])
  const layout = useMemo(() => layoutTree(persons, rels, { focus, orientation, visible }), [persons, rels, focus, orientation, visible])
  const branchQ=useAsync(()=>rootsService.accountBranches(tree.id),[tree.id,tree.updated_at])
  const accountBranches=useMemo(()=>branchQ.loading||branchQ.error?[]:branchQ.data??[],[branchQ.loading,branchQ.error,branchQ.data])
  const openBranch=(b:AccountBranch)=>nav(b.can_open_full?'/roots/trees/'+b.tree_id:'/roots/directory/'+b.tree_id+'?person='+b.other_person_id)
  const connected = useMemo(() => new Set(data.connections.filter((c) => c.status === 'confirmed').map((c) => c.person_id)), [data.connections])
  const highlight = useMemo(() => {
    if (!selected) return null
    const s = new Set<string>([selected, ...ancestorsOf(graph, selected), ...descendantsOf(graph, selected)])
    for (const r of graph.spouses.get(selected) ?? []) s.add(r.a === selected ? r.b : r.a)
    for (const r of graph.siblings.get(selected) ?? []) s.add(r.a === selected ? r.b : r.a)
    return s
  }, [graph, selected])
  const matches = useMemo(() => {
    const t = query.trim().toLowerCase()
    if (!t) return []
    return persons.filter((p) => [p.given_name, p.middle_names, p.surname, p.birth_surname, ...(p.alt_names ?? [])].filter(Boolean).join(' ').toLowerCase().includes(t)).slice(0, 8)
  }, [query, persons])
  const sel = selected ? graph.byId.get(selected) ?? null : null

  const toggleFull = async () => {
    if (!full) {
      setFull(true)
      await wrap.current?.requestFullscreen?.().catch(() => {})
    } else {
      setFull(false)
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    }
    setFitKey((k) => k + 1)
  }
  const focusOn = (id: string) => {
    setSelected(id)
    setCentre(id)
    setQuery('')
    window.setTimeout(() => setCentre(null), 600)
  }
  const done = (pid?: string,checkMatches=false) => {
    reload()
    if (pid && checkMatches && tree.role==='owner') { nav(`/roots/trees/${tree.id}/people/${pid}`); return }
    if (pid) setSelected(pid)
  }

  if (!persons.length) {
    return (
      <>
        <PageHeader title={tree.name} right={<SettingsLink id={tree.id} role={tree.role} />} />
        <EmptyState
          icon={<GitBranch className="size-5" strokeWidth={1.5} />}
          title="This tree has no family members yet"
          body="Start with whoever you know — yourself, your parents or a grandparent. You never need to know your complete ancestry."
          action={canEdit && <Button icon={<UserPlus className="size-4" />} onClick={() => setForm({ open: true, person: null })}>Add the first person</Button>}
        />
        <PersonForm open={form.open} onClose={() => setForm({ open: false, person: null })} tree={tree.id} role={tree.role} person={null} onSaved={(p) => done(p.id,true)} />
      </>
    )
  }

  return (
    <div ref={wrap} className={cn('flex flex-col bg-obsidian', full ? 'fixed inset-0 z-50' : 'min-h-[calc(100dvh-5rem)]')}>
      {!full && <PageHeader title={tree.name} right={<SettingsLink id={tree.id} role={tree.role} />} />}
      <div className="border-b border-gunmetal/60 px-3 py-2.5 lg:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 basis-full flex-1 sm:min-w-[12rem] sm:basis-auto">
            <label className="flex h-10 items-center gap-2 rounded-pill border border-gunmetal bg-carbon px-3.5 focus-within:border-gold/50">
              <Search className="size-3.5 text-silver" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search family members" aria-label="Search family members" className="w-full bg-transparent text-sm outline-none placeholder:text-silver/70" />
            </label>
            {matches.length > 0 && (
              <ul role="listbox" aria-label="Search results" className="absolute left-0 right-0 top-11 z-20 overflow-hidden rounded-2xl border border-gunmetal bg-graphite shadow-lux">
                {matches.map((p) => (
                  <li key={p.id}>
                    <button role="option" aria-selected={false} onClick={() => focusOn(p.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-pearl/5">
                      <PersonAvatar p={p} size={28} />
                      <span className="min-w-0"><span className="block truncate text-sm">{fullName(p)}</span><span className="block text-[0.68rem] text-silver">{lifespan(p)}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <select aria-label="View" value={mode} onChange={(e) => setMode(e.target.value as ViewMode)} className="h-10 rounded-pill border border-gunmetal bg-carbon px-3 text-xs text-pearl outline-none">
            {MODES.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
          </select>
          <ToolButton label={view === 'tree' ? 'Show as list' : 'Show as tree'} onClick={() => setView(view === 'tree' ? 'list' : 'tree')}>{view === 'tree' ? <List className="size-4" /> : <Network className="size-4" />}</ToolButton>
          {view === 'tree' && (
            <>
              <ToolButton label={orientation === 'vertical' ? 'Horizontal layout' : 'Vertical layout'} onClick={() => { setOrientation(orientation === 'vertical' ? 'horizontal' : 'vertical'); setFitKey((k) => k + 1) }}>
                {orientation === 'vertical' ? <ArrowLeftRight className="size-4" /> : <ArrowUpDown className="size-4" />}
              </ToolButton>
              <ToolButton label="Fit to screen" onClick={() => setFitKey((k) => k + 1)}><Crosshair className="size-4" /></ToolButton>
              <ToolButton label={full ? 'Exit full screen' : 'Full screen'} onClick={() => void toggleFull()}>{full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</ToolButton>
            </>
          )}
          {canEdit && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setForm({ open: true, person: null })}>Add person</Button>}
          {tree.role==='owner'&&<Button size="sm" variant="outline" onClick={()=>setShowLeads(v=>!v)}>Surname matches</Button>}
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.66rem] text-silver">
          <span>{roleLabel(tree.role)} · {persons.length} people{tree.status === 'archived' && ' · archived (read-only)'}</span>
          {focus && <span>Centred on {fullName(graph.byId.get(focus))}</span>}
          <span className="hidden sm:inline">Solid gold: biological · dashed: adoptive · dotted: step · ✦ deceased · padlock: protected living person</span>
        </p>
      </div>

      {tree.role==='owner'&&<TreeSurnameNotice tree={tree.id} version={tree.updated_at} expanded={showLeads} onOpen={()=>setShowLeads(true)} onClose={()=>setShowLeads(false)}/>}
      <section aria-label="Connected account branches" className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-silver">
          <span>{accountBranches.length} confirmed account branch connections</span>
          <Button size="sm" variant="ghost" onClick={branchQ.reload} loading={branchQ.loading}>Refresh connections</Button>
          {branchQ.error ? <span className="text-red-300">Could not load connected branches.</span> : null}
          {accountBranches.length === 0 ? <Link to="/roots/privacy" className="text-gold">Manage sharing</Link> : null}
        </div>
        {accountBranches.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {accountBranches.map((branch) => (
              <Button key={branch.person_id + ':' + branch.tree_id} size="sm" variant="outline" onClick={() => openBranch(branch)}>
                {branch.tree_name}
              </Button>
            ))}
          </div>
        ) : null}
      </section>
      <div className="relative flex min-h-0 flex-1">
        <div className={cn('min-w-0 flex-1', view === 'tree' ? (full ? 'h-full' : 'h-[calc(100dvh-13rem)] min-h-[26rem]') : '')}>
          {view === 'tree' ? (
            <TreeCanvas
              layout={layout}
              selected={selected}
              highlight={highlight}
              relationOf={(id) => (selected ? directRelation(graph, selected, id) : null)}
              connected={connected}
              collapsed={collapsed}
              horizontal={orientation === 'horizontal'}
              onSelect={setSelected}
              focusKey={centre}
              fitKey={fitKey}
              branches={accountBranches}
              onOpenBranch={openBranch}
            />
          ) : (
            <ListView persons={persons.filter((p) => visible.has(p.id))} rels={rels} focus={focus} onSelect={setSelected} selected={selected} />
          )}
        </div>
        {sel && (
          <aside className="hidden w-[22rem] shrink-0 overflow-y-auto border-l border-gunmetal bg-carbon lg:block" aria-label="Selected family member">
            <PersonPanel person={sel} data={data} graph={graph} canEdit={canEdit} collapsed={collapsed.has(sel.id)} onClose={() => setSelected(null)}
              onFocus={() => { setFocus(sel.id); focusOn(sel.id) }} onCollapse={() => setCollapsed((c) => { const n = new Set(c); if (n.has(sel.id)) n.delete(sel.id); else n.add(sel.id); return n })}
              onEdit={() => setForm({ open: true, person: sel })} onAdd={(relation, existing) => setAdd({ relation, anchor: sel, existing })} onRel={setRelEdit}
              onOpen={() => nav(`/roots/trees/${tree.id}/people/${sel.id}`)} />
          </aside>
        )}
      </div>
      <div className="lg:hidden">
        <Sheet open={!!sel} onClose={() => setSelected(null)} title={sel ? fullName(sel) : ''}>
          {sel && (
            <PersonPanel person={sel} data={data} graph={graph} canEdit={canEdit} collapsed={collapsed.has(sel.id)} compact onClose={() => setSelected(null)}
              onFocus={() => { setFocus(sel.id); focusOn(sel.id) }} onCollapse={() => setCollapsed((c) => { const n = new Set(c); if (n.has(sel.id)) n.delete(sel.id); else n.add(sel.id); return n })}
              onEdit={() => setForm({ open: true, person: sel })} onAdd={(relation, existing) => setAdd({ relation, anchor: sel, existing })} onRel={setRelEdit}
              onOpen={() => nav(`/roots/trees/${tree.id}/people/${sel.id}`)} />
          )}
        </Sheet>
      </div>
      <PersonForm open={form.open} onClose={() => setForm({ open: false, person: null })} tree={tree.id} role={tree.role} person={form.person} onSaved={(p) => done(p.id,true)} />
      <AddRelativeSheet open={!!add} onClose={() => setAdd(null)} anchor={add?.anchor ?? null} relation={add?.relation ?? 'parent'} connectExisting={add?.existing} canSelectMember={tree.role==='owner'} persons={persons} rels={rels} onDone={(id,isNew) => done(id,isNew)} />
      <RelationshipSheet open={!!relEdit} onClose={() => setRelEdit(null)} rel={relEdit} role={tree.role} persons={persons} tree={tree.id} onChanged={() => done()} />
    </div>
  )
}

function SettingsLink({ id, role }: { id: string; role: string }) {
  return (
    <Link to={`/roots/trees/${id}/settings`} aria-label={role === 'owner' ? 'Tree settings' : 'Tree details and collaborators'} className="grid size-10 place-items-center rounded-full text-pearl hover:bg-pearl/5">
      <Settings2 className="size-4" />
    </Link>
  )
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} className="grid size-10 place-items-center rounded-full border border-gunmetal bg-carbon text-pearl transition-colors hover:border-gold/40">
      {children}
    </button>
  )
}

function PersonPanel({ person: p, data, graph, canEdit, collapsed, compact, onClose, onFocus, onCollapse, onEdit, onAdd, onRel, onOpen }: {
  person: Person
  data: TreeData
  graph: ReturnType<typeof indexGraph>
  canEdit: boolean
  collapsed: boolean
  compact?: boolean
  onClose: () => void
  onFocus: () => void
  onCollapse: () => void
  onEdit: () => void
  onAdd: (r: Relation, existing?: boolean) => void
  onRel: (r: Relationship) => void
  onOpen: () => void
}) {
  const rels = data.relationships.filter((r) => r.a === p.id || r.b === p.id)
  const name = (id: string) => fullName(graph.byId.get(id))
  const describe = (r: Relationship) => {
    const o = r.a === p.id ? r.b : r.a
    if (r.kind === 'parent_of') return r.a === p.id ? `${SUBTYPE_LABEL[r.subtype]} parent of ${name(o)}` : `${SUBTYPE_LABEL[r.subtype]} child of ${name(o)}`
    if (r.kind === 'spouse_of') return `${r.subtype === 'former_spouse' ? 'Former spouse' : 'Spouse'} of ${name(o)}`
    if (r.kind === 'sibling_of') return `${SUBTYPE_LABEL[r.subtype]}: ${name(o)}`
    return `${r.label}: ${name(o)}`
  }
  return (
    <div className={cn('flex flex-col gap-5', !compact && 'p-5')}>
      {!compact && (
        <div className="flex items-start gap-3">
          <PersonAvatar p={p} size={52} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold">{fullName(p)}</h2>
            <p className="text-xs text-silver">{lifespan(p)}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="grid size-8 place-items-center rounded-full text-silver hover:bg-pearl/5"><X className="size-4" /></button>
        </div>
      )}
      <div className="flex flex-wrap gap-2"><LifeBadge p={p} />{p.is_me && <span className="rounded-pill border border-gold/40 px-2 py-0.5 text-[0.6rem] uppercase tracking-[0.12em] text-gold">Linked to you</span>}{p.discoverable && <span className="rounded-pill border border-gunmetal px-2 py-0.5 text-[0.6rem] uppercase tracking-[0.12em] text-silver">Discoverable ancestor</span>}</div>
      {p.protected && !p.full && <p className="text-[0.72rem] text-silver">Some details of living relatives are only visible to the owner, editors and the person themself.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant="outline" icon={<Eye className="size-3.5" />} onClick={onOpen}>Details</Button>
        <Button size="sm" variant="outline" icon={<Crosshair className="size-3.5" />} onClick={onFocus}>Focus</Button>
        <Button size="sm" variant="ghost" icon={collapsed ? <ChevronsUpDown className="size-3.5" /> : <ChevronsDownUp className="size-3.5" />} onClick={onCollapse}>{collapsed ? 'Expand branch' : 'Collapse branch'}</Button>
        <Link to={`/roots/calculator?tree=${p.tree_id}&a=${p.id}`}><Button size="sm" variant="ghost" block icon={<Calculator className="size-3.5" />}>Relationship</Button></Link>
      </div>
      {canEdit && (
        <div>
          <p className="mb-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">Add to the family</p>
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="outline" onClick={() => onAdd('parent')}>Add parent</Button>
            <Button size="sm" variant="outline" onClick={() => onAdd('spouse')}>Add spouse</Button>
            <Button size="sm" variant="outline" onClick={() => onAdd('child')}>Add child</Button>
            <Button size="sm" variant="outline" onClick={() => onAdd('sibling')}>Add sibling</Button>
            <Button size="sm" variant="ghost" icon={<Users className="size-3.5" />} onClick={() => onAdd('parent', true)}>Connect existing</Button>
            <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={onEdit}>Edit person</Button>
          </div>
          <button className="mt-2 text-xs text-silver underline-offset-2 hover:text-pearl hover:underline" onClick={() => onAdd('other')}>Record another kind of relationship</button>
        </div>
      )}
      <div>
        <p className="mb-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">Recorded relationships</p>
        {rels.length === 0 && <p className="text-xs text-silver">No relationships recorded yet.</p>}
        <ul className="flex flex-col divide-y divide-gunmetal rounded-2xl border border-gunmetal">
          {rels.map((r) => (
            <li key={r.id}>
              <button onClick={() => onRel(r)} className="flex w-full flex-col items-start gap-1 px-3.5 py-2.5 text-left hover:bg-pearl/[0.03]">
                <span className="text-sm text-pearl">{describe(r)}</span>
                <StatusBadge status={r.status} />
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[0.66rem] text-silver">Select a relationship to edit it, attach a source, dispute it or view its history.</p>
      </div>
    </div>
  )
}

/** Accessible, keyboard-friendly alternative to the canvas, grouped by generation. */
function ListView({ persons, rels, focus, onSelect, selected }: { persons: Person[]; rels: Relationship[]; focus: string | null; onSelect: (id: string) => void; selected: string | null }) {
  const groups = useMemo(() => groupByGeneration(persons, rels, focus), [persons, rels, focus])
  const g = useMemo(() => indexGraph(persons, rels), [persons, rels])
  return (
    <div className="mx-auto max-w-3xl px-4 py-5 lg:px-8" data-testid="tree-list">
      {groups.map(({ gen, people }) => (
        <section key={gen} className="mb-6" aria-label={generationLabel(gen)}>
          <h3 className="mb-2 px-1 text-[0.62rem] font-semibold uppercase tracking-[0.22em] text-gold">{generationLabel(gen)}</h3>
          <Card className="divide-y divide-gunmetal">
            {people.map((p) => {
              const parents = (g.parents.get(p.id) ?? []).map((r) => fullName(g.byId.get(r.a)))
              return (
                <button key={p.id} onClick={() => onSelect(p.id)} aria-current={selected === p.id} className={cn('flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-pearl/[0.03]', selected === p.id && 'bg-gold/5')}>
                  <PersonAvatar p={p} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-pearl">{fullName(p)}</span>
                    <span className="block truncate text-[0.7rem] text-silver">{lifespan(p)}{parents.length ? ` · child of ${parents.join(' & ')}` : ''}</span>
                  </span>
                  <LifeBadge p={p} />
                </button>
              )
            })}
          </Card>
        </section>
      ))}
    </div>
  )
}

function TreeSurnameNotice({tree,version,expanded,onOpen,onClose}:{tree:string;version:string;expanded:boolean;onOpen:()=>void;onClose:()=>void}){
  const q=useAsync(()=>rootsService.branchMatches(tree),[tree,version])
  return <><div className="px-3 py-2">{!q.loading&&!q.error&&!!q.data?.length&&<button className="w-full rounded-xl border border-gold/40 bg-carbon p-3 text-left text-xs text-gold" onClick={onOpen}>{q.data.length} possible family surname connections · Review matches</button>}</div>
    <Sheet open={expanded} onClose={onClose} title="Possible family connections">{expanded&&<BranchMatches tree={tree} version={version}/>}</Sheet></>
}
