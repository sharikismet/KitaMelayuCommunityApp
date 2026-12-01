import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AlertTriangle, BadgeCheck, CircleDashed, CircleHelp, FileCheck2, Flag, Link2, Lock, ShieldAlert, Sparkles, UserRound, Users } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { useAsync } from '@/hooks/useAsync'
import { cn } from '@/lib/asset'
import { fullName, initials, lifespan } from '@/lib/genealogy'
import { rootsService, type PathNode, type Person, type RelationResult, type RelStatus, type TreeInfo } from '@/services/roots'
import { Card } from '@/components/ui/primitives'
import { Select, ReasonSheet } from '@/components/ui/FormBits'
import { useToast } from '@/components/ui/Toast'

/** Remounts Kita Roots screens per account so no private genealogy state carries over after switching. */
export function RootsKeyed({ children }: { children: ReactNode }) {
  const { session } = useApp()
  return <div key={session?.kind === 'user' ? session.user.id : 'none'}>{children}</div>
}

/** Runs an action with a toast; returns true on success. Ignores results after unmount. */
export function useRun() {
  const toast = useToast()
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  return async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn()
      if (ok && alive.current) toast(ok)
      return true
    } catch (e) {
      if (alive.current) toast((e as Error).message)
      return false
    }
  }
}

const STATUS: Record<RelStatus, { label: string; icon: ReactNode; cls: string }> = {
  unconfirmed: { label: 'Unconfirmed', icon: <CircleDashed className="size-3" />, cls: 'border-gunmetal text-silver' },
  family_confirmed: { label: 'Family-confirmed', icon: <BadgeCheck className="size-3" />, cls: 'border-gold/40 text-gold' },
  document_supported: { label: 'Document-supported', icon: <FileCheck2 className="size-3" />, cls: 'border-gold/60 bg-gold/10 text-gold' },
  disputed: { label: 'Disputed', icon: <AlertTriangle className="size-3" />, cls: 'border-red-400/40 text-red-300 light:text-red-700' },
}
export function StatusBadge({ status, className }: { status: RelStatus; className?: string }) {
  const s = STATUS[status]
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-pill border px-2 py-0.5 text-[0.62rem] font-medium uppercase tracking-[0.12em]', s.cls, className)}>
      {s.icon}
      {s.label}
    </span>
  )
}

export function LifeBadge({ p }: { p: Partial<Person> }) {
  const label = p.living_status === 'deceased' ? 'Deceased' : p.living_status === 'living' ? 'Living' : 'Status unknown'
  return (
    <span className="inline-flex items-center gap-1 rounded-pill border border-gunmetal px-2 py-0.5 text-[0.6rem] uppercase tracking-[0.12em] text-silver">
      {p.living_status === 'deceased' ? <span aria-hidden>✦</span> : <Lock className="size-2.5" />}
      {label}
      {p.minor && ' · child'}
    </span>
  )
}

export function PersonAvatar({ p, size = 40, url }: { p: Partial<Person>; size?: number; url?: string | null }) {
  const deceased = p.living_status === 'deceased'
  return (
    <div
      className={cn('grid shrink-0 place-items-center overflow-hidden rounded-full border font-brand', deceased ? 'border-gold/50 bg-obsidian text-gold' : 'border-gunmetal bg-graphite text-pearl')}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
      aria-hidden
    >
      {url ? <img src={url} alt="" className="size-full object-cover" /> : p.restricted ? <Lock className="size-3.5" /> : initials(p)}
    </div>
  )
}

export function PersonLine({ p, to, right }: { p: Partial<Person>; to?: string; right?: ReactNode }) {
  const body = (
    <div className="flex items-center gap-3 px-4 py-3">
      <PersonAvatar p={p} size={38} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[0.9rem] text-pearl">
          {fullName(p)} {p.is_me && <span className="ml-1 text-[0.62rem] uppercase tracking-[0.14em] text-gold">You</span>}
        </p>
        <p className="truncate text-xs text-silver">{lifespan(p)}</p>
      </div>
      {right}
    </div>
  )
  return to ? (
    <Link to={to} className="block transition-colors hover:bg-pearl/[0.03]">
      {body}
    </Link>
  ) : (
    body
  )
}

export function Note({ icon, children, tone = 'gold' }: { icon?: ReactNode; children: ReactNode; tone?: 'gold' | 'warn' }) {
  return (
    <p className={cn('flex items-start gap-2 text-[0.72rem] leading-relaxed', tone === 'warn' ? 'text-red-300 light:text-red-700' : 'text-silver')}>
      <span className={cn('mt-0.5 shrink-0', tone === 'warn' ? '' : 'text-gold')}>{icon ?? <ShieldAlert className="size-3.5" />}</span>
      <span>{children}</span>
    </p>
  )
}

export const GENEALOGY_DISCLAIMER =
  'Kita Roots shows relationships recorded by families. Community-confirmed records are not scientific or genetic proof, and missing records never mean that people are unrelated.'

/** Lets a screen work with one of the member's trees, remembered in the URL (?tree=). */
export function useTreePicker() {
  const [params, setParams] = useSearchParams()
  const trees = useAsync(() => rootsService.trees(), [])
  const list = trees.data ?? []
  const id = params.get('tree') ?? list[0]?.id ?? null
  const tree = list.find((t) => t.id === id) ?? null
  const setTree = (t: string) => setParams((p) => { p.set('tree', t); return p }, { replace: true })
  return { trees, list, id, tree, setTree }
}

export function TreeSelect({ list, value, onChange }: { list: TreeInfo[]; value: string | null; onChange: (id: string) => void }) {
  if (list.length < 2) return null
  return (
    <Select label="Family tree" value={value ?? ''} onChange={onChange} placeholder="Choose a tree" options={list.map((t) => t.id)} labels={Object.fromEntries(list.map((t) => [t.id, `${t.name} (${t.role})`]))} />
  )
}

export const RESULT_TITLE: Record<RelationResult['status'], string> = {
  related: 'Recorded family relationship found',
  potential: 'Potential connection requiring confirmation',
  not_found: 'No relationship found within the available confirmed records',
  insufficient: 'Insufficient genealogy information',
  consent_required: 'Consent required',
  unavailable: 'Comparison unavailable',
  link_required: 'Account-to-record link required',
}

const edgeText = (e: string | null, dir: 'up' | 'down') => {
  if (!e) return null
  if (e === 'link' || e === 'account') return 'Same person in a connected tree'
  const [kind, sub] = e.split(':')
  if (kind === 'sibling') return sub === 'full' ? 'Recorded siblings (both parents)' : sub === 'half' ? 'Recorded half-siblings' : 'Recorded siblings (parents not recorded)'
  const s = sub === 'biological' ? '' : `${sub} `
  return dir === 'up' ? `${s}child of` : `${s}parent of`
}

export function PathView({ path }: { path: PathNode[] }) {
  return (
    <ol aria-label="Relationship path" className="mt-4 flex flex-col">
      {path.map((n, i) => (
        <li key={i} className="relative pl-7">
          <span className={cn('absolute left-2 top-2.5 size-2.5 rounded-full border', n.node.masked ? 'border-gunmetal bg-graphite' : n.node.virtual ? 'border-dashed border-gold/60' : 'border-gold bg-gold/30')} aria-hidden />
          {i < path.length - 1 && <span className={cn('absolute left-[0.82rem] top-5 h-[calc(100%-0.6rem)] w-px', n.edge === 'link' || n.edge === 'account' ? 'border-l border-dashed border-gold/60' : 'bg-gunmetal')} aria-hidden />}
          <div className="pb-3">
            <p className="text-sm text-pearl">
              {n.node.masked ? <span className="italic text-silver">A recorded ancestor in a connected family tree</span> : n.node.virtual ? <span className="italic text-silver">Shared parents not recorded</span> : n.node.name}
              {n.cross_tree && (
                <span className="ml-2 inline-flex items-center gap-1 rounded-pill border border-gold/40 px-1.5 text-[0.58rem] uppercase tracking-[0.12em] text-gold">
                  <Link2 className="size-2.5" /> Connected tree
                </span>
              )}
            </p>
            {!n.node.masked && !n.node.virtual && (n.node.birth_year || n.node.death_year) && (
              <p className="text-[0.7rem] text-silver">{[n.node.birth_year, n.node.death_year].map((y) => y ?? '?').join(' – ')}</p>
            )}
            {i < path.length - 1 && <p className="mt-1 text-[0.66rem] uppercase tracking-[0.14em] text-silver/80">{edgeText(n.edge, n.dir)}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function RelationshipResultCard({ r, subject }: { r: RelationResult; subject?: string }) {
  const found = r.status === 'related' || r.status === 'potential'
  return (
    <Card gold={r.status === 'related'} className="p-5" data-testid="relationship-result">
      <p className="flex items-center gap-2 text-[0.64rem] font-semibold uppercase tracking-[0.22em] text-gold">
        {r.status === 'related' ? <BadgeCheck className="size-3.5" /> : r.status === 'potential' ? <Sparkles className="size-3.5" /> : <CircleHelp className="size-3.5" />}
        {RESULT_TITLE[r.status]}
      </p>
      {found && (r.pair || r.term) && (
        <h3 className="mt-3 font-display text-xl font-semibold text-pearl first-letter:uppercase">{r.code === 'cousin' || r.code === 'sibling' ? r.pair : subject ? `${subject} ${r.term}` : r.term}</h3>
      )}
      {r.explanation && <p className="mt-2 text-sm leading-relaxed text-silver">{r.explanation}</p>}
      {found && (
        <div className="mt-3 flex flex-wrap gap-2 text-[0.66rem] uppercase tracking-[0.12em]">
          {r.via && r.via !== 'blood' && r.via !== 'none' && <span className="rounded-pill border border-gunmetal px-2 py-0.5 text-silver">{r.via === 'adoption' ? 'Through adoption' : r.via === 'marriage' ? 'Through marriage' : 'Recorded directly'}</span>}
          {r.via === 'blood' && <span className="rounded-pill border border-gold/40 px-2 py-0.5 text-gold">Recorded biological ancestry</span>}
          {r.half === 'unknown' && r.code !== 'ancestor' && r.code !== 'descendant' && <span className="rounded-pill border border-gunmetal px-2 py-0.5 text-silver">Full or half not recorded</span>}
          {typeof r.ga === 'number' && typeof r.gb === 'number' && <span className="rounded-pill border border-gunmetal px-2 py-0.5 text-silver">Shared ancestor {r.ga} / {r.gb} generations up</span>}
          {r.confirmed === false && <span className="rounded-pill border border-gunmetal px-2 py-0.5 text-silver">Includes unconfirmed records</span>}
        </div>
      )}
      {r.path && r.path.length > 0 && <PathView path={r.path} />}
      {!!r.other_relationships?.length && (
        <div className="mt-4 border-t border-gunmetal pt-3">
          <p className="text-[0.64rem] font-semibold uppercase tracking-[0.2em] text-silver">Also recorded as</p>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-pearl">
            {r.other_relationships.map((o, i) => (
              <li key={i} className="capitalize">
                {o.pair} {!o.confirmed && <span className="text-xs normal-case text-silver">(unconfirmed)</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(r.conflicting || r.truncated) && (
        <div className="mt-3">
          <Note tone="warn">{r.truncated ? 'The search reached its generation limit, so the result may be incomplete.' : 'Some disputed records were excluded from this calculation.'}</Note>
        </div>
      )}
      <div className="mt-4">
        <Note>{GENEALOGY_DISCLAIMER}</Note>
      </div>
    </Card>
  )
}

export const REPORT_KINDS: [string, string][] = [
  ['incorrect_record', 'Incorrect historical record'],
  ['false_identity', 'False family identity claim'],
  ['unauthorised_personal_info', 'Unauthorised personal information'],
  ['inappropriate_media', 'Inappropriate photograph or document'],
  ['privacy_violation', 'Privacy violation'],
  ['abusive_contribution', 'Abusive contribution'],
  ['fraudulent_ancestor_claim', 'Fraudulent shared-ancestor claim'],
  ['disputed_connection', 'Disputed cross-tree connection'],
  ['other', 'Something else'],
]

export function ReportButton({ type, target, label = 'Report' }: { type: 'person' | 'relationship' | 'link' | 'claim' | 'archive' | 'tree'; target: string; label?: string }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState('incorrect_record')
  const toast = useToast()
  return (
    <>
      <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-xs text-silver hover:text-pearl">
        <Flag className="size-3.5" /> {label}
      </button>
      <ReasonSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Report to Kita Roots moderators"
        description="Moderators see only what you report and the minimum context needed — never your whole family tree."
        label="What is wrong?"
        confirm="Send report"
        onConfirm={async (note) => {
          await rootsService.report(type, target, kind, note)
          toast('Report sent to moderators')
        }}
      >
        <Select label="Reason" value={kind} onChange={setKind} placeholder="Choose a reason" options={REPORT_KINDS.map(([k]) => k)} labels={Object.fromEntries(REPORT_KINDS)} />
      </ReasonSheet>
    </>
  )
}

export function StatTile({ value, label, icon }: { value: number | string | undefined; label: string; icon?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-gunmetal bg-obsidian/60 px-4 py-3.5">
      <p className="flex items-center gap-1.5 text-[0.6rem] uppercase tracking-[0.18em] text-silver">
        {icon}
        {label}
      </p>
      <p className="mt-1 font-display text-2xl font-semibold text-pearl">{value ?? '–'}</p>
    </div>
  )
}

export const roleLabel = (r?: string | null) => (r === 'owner' ? 'Owner' : r === 'editor' ? 'Editor' : r === 'viewer' ? 'Viewer' : '')
export const RoleIcon = ({ role }: { role?: string | null }) => (role === 'owner' ? <BadgeCheck className="size-3" /> : role === 'editor' ? <Users className="size-3" /> : <UserRound className="size-3" />)
