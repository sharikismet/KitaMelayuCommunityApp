import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Calculator as CalcIcon, GitBranch } from 'lucide-react'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/FormBits'
import { Card, EmptyState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { fullName } from '@/lib/genealogy'
import { rootsService, type Person, type RelationResult } from '@/services/roots'
import { Note, RelationshipResultCard, RootsKeyed } from './shared'

export function CalculatorPage() {
  return (
    <RootsKeyed>
      <Calculator />
    </RootsKeyed>
  )
}

function PersonPicker({ label, trees, tree, setTree, value, onChange }: { label: string; trees: { id: string; name: string }[]; tree: string; setTree: (t: string) => void; value: string; onChange: (id: string) => void }) {
  const people = useAsync(() => (tree ? rootsService.tree(tree).then((t) => t.persons) : Promise.resolve([] as Person[])), [tree])
  const list = [...(people.data ?? [])].sort((a, b) => fullName(a).localeCompare(fullName(b)))
  return (
    <Card className="flex flex-col gap-3 p-4">
      <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-gold">{label}</p>
      {trees.length > 1 && <Select label="Tree" value={tree} onChange={(t) => { setTree(t); onChange('') }} placeholder="Choose a tree" options={trees.map((t) => t.id)} labels={Object.fromEntries(trees.map((t) => [t.id, t.name]))} />}
      <Select label="Person" value={value} onChange={onChange} placeholder={people.loading ? 'Loading…' : 'Choose a person'} options={list.map((p) => p.id)} labels={Object.fromEntries(list.map((p) => [p.id, `${fullName(p)}${p.birth_year ? ` (${p.birth_year})` : ''}`]))} />
    </Card>
  )
}

function Calculator() {
  const [params] = useSearchParams()
  const trees = useAsync(() => rootsService.trees(), [])
  const first = params.get('tree') ?? ''
  const [ta, setTa] = useState(first)
  const [tb, setTb] = useState(first)
  const [a, setA] = useState(params.get('a') ?? '')
  const [b, setB] = useState('')
  const [res, setRes] = useState<RelationResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const list = trees.data ?? []
  const ta2 = ta || list[0]?.id || ''
  const tb2 = tb || list[0]?.id || ''
  return (
    <>
      <PageHeader title="Relationship calculator" />
      <Page className="flex flex-col gap-5 py-6 pb-16">
        {trees.loading && !trees.data && <Skeleton className="h-40" />}
        {trees.data && !list.length && <EmptyState icon={<GitBranch className="size-5" strokeWidth={1.5} />} title="No family trees yet" body="Create or join a family tree to calculate recorded relationships." />}
        {list.length > 0 && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <PersonPicker label="First person" trees={list} tree={ta2} setTree={setTa} value={a} onChange={setA} />
              <PersonPicker label="Second person" trees={list} tree={tb2} setTree={setTb} value={b} onChange={setB} />
            </div>
            {error && <p role="alert" className="text-sm text-red-300 light:text-red-700">{error}</p>}
            <Button
              icon={<CalcIcon className="size-4" />}
              loading={busy}
              disabled={!a || !b}
              onClick={async () => {
                setBusy(true)
                setError(undefined)
                try {
                  setRes(await rootsService.calculate(a, b))
                } catch (e) {
                  setError((e as Error).message)
                } finally {
                  setBusy(false)
                }
              }}
            >
              Calculate relationship
            </Button>
            {res && <RelationshipResultCard r={res} subject={res.b ? `${res.b.given_name} is ${res.a?.given_name}’s` : undefined} />}
            <Note>Calculations use confirmed biological, adoptive and marital records in your trees and, where families allow it, confirmed connections to other trees. Records from other families appear without names.</Note>
          </>
        )}
      </Page>
    </>
  )
}
