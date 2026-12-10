import { memo, useEffect, useMemo, useRef } from 'react'
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getSmoothStepPath,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Link2, Lock } from 'lucide-react'
import { cn } from '@/lib/asset'
import { CARD_H, CARD_W, fullName, generationLabel, lifespan, type Layout } from '@/lib/genealogy'
import type { AccountBranch, Person } from '@/services/roots'

type PersonData = { person: Person; selected: boolean; dim: boolean; relation: string | null; connected: boolean; collapsed: boolean; horizontal: boolean; onSelect: (id: string) => void }
type UnionData = { horizontal: boolean; dim: boolean }
type LabelData = { label: string }
type KinData = { kind: string; subtype: string; status: string; hi: boolean; dim: boolean; label?: string | null }

const PersonNode = memo(function PersonNode({ data }: NodeProps<Node<PersonData>>) {
  const p = data.person
  const dead = p.living_status === 'deceased'
  const h = data.horizontal
  return (
    <>
      <Handle type="target" position={h ? Position.Left : Position.Top} id="in" className="!size-1 !border-0 !bg-transparent" isConnectable={false} />
      <Handle type="source" position={h ? Position.Right : Position.Bottom} id="out" className="!size-1 !border-0 !bg-transparent" isConnectable={false} />
      <Handle type="source" position={h ? Position.Bottom : Position.Right} id="side-out" className="!size-1 !border-0 !bg-transparent" isConnectable={false} />
      <Handle type="target" position={h ? Position.Top : Position.Left} id="side-in" className="!size-1 !border-0 !bg-transparent" isConnectable={false} />
      <button
        type="button"
        onClick={() => data.onSelect(p.id)}
        aria-label={`${fullName(p)}, ${lifespan(p)}${data.relation ? `, ${data.relation}` : ''}`}
        aria-pressed={data.selected}
        className={cn(
          'flex h-full w-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border px-3 py-2.5 text-left transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold',
          dead ? 'border-gold/35 bg-[linear-gradient(160deg,var(--km-carbon),var(--km-obsidian))]' : 'border-gunmetal bg-carbon',
          data.selected && 'border-gold shadow-gold',
          data.dim && 'opacity-35',
        )}
        style={{ width: CARD_W, height: CARD_H }}
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 flex-1">
            <span className="block break-words line-clamp-2 text-[0.88rem] leading-tight font-semibold text-pearl">{[p.middle_names,p.surname].filter(Boolean).join(' ')||p.given_name}</span>
            {(p.middle_names||p.surname)&&<span className="block truncate text-[0.7rem] text-silver">{p.given_name}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-gold">
            {p.protected && <Lock className="size-3 text-silver" aria-label="Living or status unknown: protected" />}
            {dead && <span aria-label="Deceased" className="text-[0.7rem]">✦</span>}
            {data.connected && <Link2 className="size-3" aria-label="Connected to another family tree" />}
          </span>
        </span>
        <span className="flex min-w-0 flex-wrap items-end justify-between gap-1">
          <span className="truncate text-[0.66rem] text-silver">{lifespan(p)}</span>
          {(p.is_me || data.relation) && (
            <span className="max-w-full truncate rounded-pill border border-gold/30 px-1.5 text-[0.52rem] uppercase tracking-[0.12em] text-gold">{p.is_me ? 'You' : data.relation}</span>
          )}
        </span>
        {data.collapsed && <span className="absolute bottom-0 left-1/2 -translate-x-1/2 rounded-pill border border-gold/50 bg-obsidian px-1.5 text-[0.55rem] text-gold">+ hidden</span>}
      </button>
    </>
  )
})

const UnionNode = memo(function UnionNode({ data }: NodeProps<Node<UnionData>>) {
  return (
    <>
      <Handle type="target" position={data.horizontal ? Position.Left : Position.Top} id="in" className="!size-1 !border-0 !bg-transparent" isConnectable={false} />
      <Handle type="source" position={data.horizontal ? Position.Right : Position.Bottom} id="out" className="!size-1 !border-0 !bg-transparent" isConnectable={false} />
      <span className={cn('block size-2.5 rotate-45 border border-gold/70 bg-obsidian', data.dim && 'opacity-30')} aria-hidden />
    </>
  )
})

const GenLabel = memo(function GenLabel({ data }: NodeProps<Node<LabelData>>) {
  return <span className="pointer-events-none block w-[172px] break-words text-[0.6rem] font-semibold uppercase tracking-[0.24em] text-gold/70">{data.label}</span>
})

/** Line style communicates type and status without relying on colour alone (dashes + text labels). */
function dash(kind: string, subtype: string, status: string) {
  if (status === 'disputed') return '3 5'
  if (kind === 'sibling') return '1 6'
  if (kind === 'other') return '10 4 2 4'
  if (kind === 'spouse') return subtype === 'former_spouse' ? '6 5' : undefined
  if (subtype === 'adoptive') return '7 4'
  if (subtype === 'step') return '2 4'
  if (subtype === 'foster' || subtype === 'guardian') return '8 3 2 3'
  return undefined
}
const edgeLabel = (d: KinData) =>
  d.status === 'disputed' ? 'Disputed' : d.kind === 'other' ? d.label ?? 'Other' : d.subtype === 'adoptive' ? 'Adoptive' : d.subtype === 'step' ? 'Step' : d.subtype === 'foster' ? 'Foster' : d.subtype === 'guardian' ? 'Guardian' : d.subtype === 'former_spouse' ? 'Former' : d.kind === 'sibling' ? 'Siblings' : d.status === 'unconfirmed' ? 'Unconfirmed' : null

function KinEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<Edge<KinData>>) {
  const d = data!
  const [path, lx, ly] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 14 })
  const stroke = d.status === 'disputed' ? 'rgb(248 113 113 / 0.8)' : d.kind === 'parent' ? 'var(--km-gold)' : 'var(--km-silver)'
  const label = edgeLabel(d)
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{ stroke, strokeWidth: d.hi ? 2.4 : 1.4, strokeDasharray: dash(d.kind, d.subtype, d.status), opacity: d.dim ? 0.18 : d.status === 'unconfirmed' ? 0.55 : 0.9 }}
      />
      {label && !d.dim && (
        <EdgeLabelRenderer>
          <span
            className="nodrag nopan pointer-events-none absolute hidden sm:inline-block rounded-pill border border-gunmetal bg-obsidian px-1.5 py-px text-[0.52rem] uppercase tracking-[0.12em] text-silver"
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}
          >
            {label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

type BranchData={branch:AccountBranch;onOpen:(branch:AccountBranch)=>void}
function ConnectedBranchNode({data}:NodeProps<Node<BranchData>>){
  return <><Handle type="target" position={Position.Left} id="in" className="!size-1 !border-0 !bg-transparent" isConnectable={false}/><button type="button" className="flex h-full w-full flex-col justify-center gap-1 rounded-xl border border-dashed border-gold/70 bg-carbon p-3 text-left" onClick={()=>data.onOpen(data.branch)} aria-label={'Open connected branch '+data.branch.tree_name}><span className="flex items-center gap-1 text-[0.68rem] text-gold"><Link2 className="size-3"/> Same confirmed account</span><span className="line-clamp-2 break-words text-sm font-medium text-pearl">{data.branch.tree_name}</span><span className="text-[0.62rem] text-silver">Open linked family branch</span></button></>
}
const nodeTypes = { person: PersonNode, union: UnionNode, gen: GenLabel, branch:ConnectedBranchNode }
const edgeTypes = { kin: KinEdge }

export type CanvasProps = {
  layout: Layout
  selected: string | null
  highlight: Set<string> | null
  relationOf: (id: string) => string | null
  connected: Set<string>
  collapsed: Set<string>
  horizontal: boolean
  onSelect: (id: string | null) => void
  focusKey: string | null
  fitKey: number
  branches?:AccountBranch[]
  onOpenBranch?:(branch:AccountBranch)=>void
}

function Inner(p: CanvasProps & { box: React.RefObject<HTMLDivElement | null> }) {
  const rf = useReactFlow()
  const nodes: Node[] = useMemo(() => {
    const persons = p.layout.nodes.filter((n) => n.kind === 'person')
    const minX = Math.min(0, ...persons.map((n) => n.x))
    const minY = Math.min(0, ...persons.map((n) => n.y))
    const labels: Node[] = p.horizontal
      ? []
      : p.layout.generations.map((g) => ({ id: `gen:${g.gen}`, type: 'gen', position: { x: minX - 205, y: g.pos + minY + CARD_H / 2 - 8 }, data: { label: generationLabel(g.gen) }, selectable: false, draggable: false, focusable: false }))
    const maxX=Math.max(0,...persons.map(n=>n.x+CARD_W))
    const visible=new Set(persons.map(n=>n.id))
    const branchNodes:Node[]=p.onOpenBranch?(p.branches??[]).filter(b=>visible.has(b.person_id)).map((b,i)=>({id:'branch:'+b.person_id+':'+b.tree_id,type:'branch',position:{x:maxX+120,y:minY+i*138},data:{branch:b,onOpen:p.onOpenBranch!},width:220,height:110,draggable:false})):[]
    return [
      ...labels,...branchNodes,
      ...p.layout.nodes.map((n) =>
        n.kind === 'union'
          ? { id: n.id, type: 'union', position: { x: n.x - 5, y: n.y - 5 }, data: { horizontal: p.horizontal, dim: !!p.highlight }, selectable: false, draggable: false, focusable: false }
          : {
              id: n.id,
              type: 'person',
              position: { x: n.x, y: n.y },
              data: {
                person: n.person!,
                selected: p.selected === n.id,
                dim: !!p.highlight && !p.highlight.has(n.id),
                relation: p.selected ? p.relationOf(n.id) : null,
                connected: p.connected.has(n.id)||(p.branches??[]).some(b=>b.person_id===n.id),
                collapsed: p.collapsed.has(n.id),
                horizontal: p.horizontal,
                onSelect: (id: string) => p.onSelect(id),
              },
              draggable: false,
              width: CARD_W,
              height: CARD_H,
            },
      ),
    ]
  }, [p])
  const edges: Edge[] = useMemo(
    () => [
      ...p.layout.edges.map((e) => {
        const ends = [e.source, e.target]
        const hi = !!p.highlight && ends.every((x) => x.startsWith('u:') || p.highlight!.has(x))
        const side = e.kind === 'sibling' || e.kind === 'other' || (e.kind === 'spouse' && !e.target.startsWith('u:'))
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          type: 'kin',
          sourceHandle: side ? 'side-out' : 'out',
          targetHandle: side ? 'side-in' : 'in',
          data: { kind: e.kind, subtype: e.subtype, status: e.status, hi, dim: !!p.highlight && !hi, label: e.label },
          focusable: false,
        }
      }),
      ...(p.onOpenBranch?(p.branches??[]).filter(b=>p.layout.nodes.some(n=>n.id===b.person_id)).map(b=>({id:'branch-edge:'+b.person_id+':'+b.tree_id,source:b.person_id,target:'branch:'+b.person_id+':'+b.tree_id,sourceHandle:p.horizontal?'out':'side-out',targetHandle:'in',type:'smoothstep',style:{stroke:'var(--km-gold)',strokeDasharray:'6 4'},focusable:false})):[])
    ],
    [p.layout.nodes,p.layout.edges,p.highlight,p.branches,p.horizontal,p.onOpenBranch],
  )
  // The React Flow instance changes identity as the viewport moves, so effects read it through a ref
  // and run only for explicit fit/focus requests (otherwise centring would re-trigger itself forever).
  const rfRef = useRef(rf)
  rfRef.current = rf
  const nodesRef = useRef(p.layout.nodes)
  nodesRef.current = p.layout.nodes
  useEffect(() => {
    const t = window.setTimeout(() => {
      const sized = (p.box.current?.clientWidth ?? 0) > 0 && (p.box.current?.clientHeight ?? 0) > 0
      void rfRef.current.fitView({ padding: 0.18, duration: sized ? 300 : 0 })
    }, 30)
    return () => {
      window.clearTimeout(t)
    }
  }, [p.fitKey,p.branches?.length])
  useEffect(() => {
    if (!p.focusKey) return
    const n = nodesRef.current.find((x) => x.id === p.focusKey)
    if (!n) return
    // Animate only inside a laid-out canvas; animating a zero-sized viewport never settles.
    const sized = (p.box.current?.clientWidth ?? 0) > 0 && (p.box.current?.clientHeight ?? 0) > 0
    void rfRef.current.setCenter(n.x + CARD_W / 2, n.y + CARD_H / 2, sized ? { zoom: 1.1, duration: 400 } : { zoom: 1.1 })
  }, [p.focusKey])
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onPaneClick={() => p.onSelect(null)}
      nodesDraggable={false}
      nodesConnectable={false}
      edgesFocusable={false}
      minZoom={0.15}
      maxZoom={2}
      fitView
      // Virtualise only large trees; small trees render fully (also keeps keyboard access predictable).
      onlyRenderVisibleElements={p.layout.nodes.length > 150}
      proOptions={{ hideAttribution: true }}
      className="km-flow"
    >
      <Background gap={28} size={1} color="var(--km-gunmetal)" />
      <Controls showInteractive={false} position="bottom-right" />
      <MiniMap pannable zoomable className="!hidden md:!block" nodeColor={(n) => (n.type === 'person' ? 'var(--km-gold)' : 'transparent')} maskColor="rgb(8 8 8 / 0.6)" />
    </ReactFlow>
  )
}

export function TreeCanvas(p: CanvasProps) {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <div ref={ref} className="h-full w-full" data-testid="tree-canvas">
      <ReactFlowProvider>
        <Inner {...p} box={ref} />
      </ReactFlowProvider>
    </div>
  )
}
