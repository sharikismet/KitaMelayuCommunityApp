import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// ------------------------------------------------------------------ environment
beforeAll(() => {
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = RO
  ;(globalThis as { DOMMatrixReadOnly?: unknown }).DOMMatrixReadOnly ??= class {
    m22 = 1
  }
})

// ------------------------------------------------------------------ mocks
const svc = vi.hoisted(() => {
  const f = () => vi.fn()
  return {
    dashboard: f(), trees: f(), tree: f(), createTree: f(), updateTree: f(), saveLayout: f(), savePerson: f(), addRelative: f(), updateRelationship: f(),
    sources: f(), history: f(), inbox: f(), respondInvitation: f(), respondClaim: f(), respondTransfer: f(), suggestions: f(), dismissSuggestion: f(),
    requestLink: f(), discover: f(), linkRequests: f(), respondLink: f(), connections: f(), network: f(), calculate: f(), comparisons: f(),
    respondComparison: f(), comparisonResult: f(), revokeComparison: f(), setComparisonShare: f(), requestComparison: f(), ancestorCheck: f(), ancestorConsent: f(),
    setDiscovery: f(), accountBranches: f(), branchConsent: f(), setBranchConsent: f(), addMemberRecord: f(), inviteSelectedMember: f(), directoryBranches: f(), directorySearch: f(), directoryPreview: f(), branchMatches: f(), myClaims: f(), mySubjectRequests: f(), import: f(), export: f(), signedUrls: f(), revokeClaim: f(),
  }
})
vi.mock('@/services/roots', () => ({ rootsService: svc, ARCHIVE_TYPES: { 'image/jpeg': 'jpg' }, ARCHIVE_MAX_BYTES: 15 * 1024 * 1024 }))
const app = vi.hoisted(() => ({ session: { kind: 'user', user: { id: 'u1', name: 'Amira', roles: [] as string[] } }, profile: { full_name: 'Amira Kassim' } }))
vi.mock('@/app/AppContext', () => ({ useApp: () => app, initialsOf: () => 'A' }))

import { RootsHome } from '@/screens/roots/RootsHome'
import { TreeCreatePage } from '@/screens/roots/TreeCreate'
import { TreeViewPage } from '@/screens/roots/TreeView'
import { InvitationsPage } from '@/screens/roots/Invitations'
import { DiscoverPage } from '@/screens/roots/Discover'
import { ConnectionsPage } from '@/screens/roots/Connections'
import { CalculatorPage } from '@/screens/roots/Calculator'
import { HowRelatedPage } from '@/screens/roots/HowRelated'
import { RootsPrivacyPage } from '@/screens/roots/RootsPrivacy'
import { ImportExportPage } from '@/screens/roots/ImportExport'
import { AncestorCheckPanel } from '@/screens/matches/AncestorCheck'

// ------------------------------------------------------------------ fictional fixtures
const person = (id: string, given: string, extra: Record<string, unknown> = {}) => ({
  id, tree_id: 't1', given_name: given, surname: 'Kassim', gender: null, living_status: 'living', protected: true, minor: false, restricted: false,
  claimed: false, is_me: false, discoverable: false, full: true, version: 1, ...extra,
})
const rel = (id: string, a: string, b: string, extra: Record<string, unknown> = {}) => ({
  id, tree_id: 't1', a, b, kind: 'parent_of', subtype: 'biological', label: null, status: 'family_confirmed', start_year: null, end_year: null, notes: null,
  dispute_note: null, version: 1, created_at: '', confirmed_at: null, sources: 0, ...extra,
})
const treeInfo = (id: string, name: string, role = 'editor') => ({
  id, name, description: null, cover_path: null, branch: 'combined', status: 'active', network_participation: false, reference_person: null,
  created_at: '', updated_at: '', role, owner_name: 'Owner', can_export: role === 'owner', people: 3, collaborators: 1, connections: 0,
})
const treeData = (id = 't1', role = 'editor', name = 'Kassim family') => ({
  tree: treeInfo(id, name, role),
  persons: [
    person('me', 'Amira', { is_me: true, gender: 'female' }),
    person('f', 'Rauf', { gender: 'male' }),
    person('gf', 'Yusuf', { gender: 'male', living_status: 'deceased', protected: false, birth_year: 1920 }),
  ].map((p) => ({ ...p, tree_id: id })),
  relationships: [rel('r1', 'f', 'me'), rel('r2', 'gf', 'f')],
  layout: {},
  connections: [],
})

function Path() {
  const nav = useNavigate()
  ;(globalThis as { __nav?: typeof nav }).__nav = nav
  return null
}
const renderAt = (path: string, routes: [string, React.ReactNode][]) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Path />
      <Routes>
        {routes.map(([p, el]) => <Route key={p} path={p} element={el} />)}
      </Routes>
    </MemoryRouter>,
  )
const go = (to: string) => act(() => { void (globalThis as unknown as { __nav: (t: string) => void }).__nav(to) })

beforeEach(() => {
  for (const fn of Object.values(svc)) fn.mockReset()
  svc.saveLayout.mockResolvedValue(undefined)
  svc.sources.mockResolvedValue([])
  svc.signedUrls.mockResolvedValue({})
  svc.branchMatches.mockResolvedValue([])
  svc.accountBranches.mockResolvedValue([])
  svc.branchConsent.mockResolvedValue(false)
  svc.directoryBranches.mockResolvedValue([])
  svc.directorySearch.mockResolvedValue([])
  app.session = { kind: 'user', user: { id: 'u1', name: 'Amira', roles: [] } }
})
afterEach(cleanup)

const dash = (over: Record<string, unknown> = {}) => ({
  stats: { members: 0, generations: 0, confirmed_relationships: 0, connected_trees: 0, historical_records: 0, collaborators: 0 },
  trees: [], recent: [], pending: { invitations: 0, connection_requests: 0, suggestions: 0, comparisons: 0 }, confirmed_connections: 0, linked_records: 0, discovery_on: false, ...over,
})

// ================================================================== dashboard
describe('Kita Roots dashboard', () => {
  it('shows real statistics and a meaningful empty state (no fabricated records)', async () => {
    svc.dashboard.mockResolvedValue(dash())
    renderAt('/roots', [['/roots', <RootsHome />]])
    expect(await screen.findByText('Begin your first family tree')).toBeTruthy()
    for (const l of ['Family members', 'Generations', 'Confirmed relationships', 'Connected trees', 'Historical records', 'Collaborators']) expect(screen.getByText(l)).toBeTruthy()
    expect(screen.getByText('Relationship calculator')).toBeTruthy()
    expect(screen.queryByText(/Yusuf|Kassim/)).toBeNull()
  })
  it('lists my trees and shared trees', async () => {
    svc.dashboard.mockResolvedValue(dash({ trees: [treeInfo('t1', 'Kassim family', 'owner'), treeInfo('t2', 'Salleh family', 'viewer')], stats: { members: 12, generations: 4, confirmed_relationships: 9, connected_trees: 1, historical_records: 3, collaborators: 2 } }))
    renderAt('/roots', [['/roots', <RootsHome />]])
    expect(await screen.findByText('Kassim family')).toBeTruthy()
    expect(screen.getByText('Shared with me')).toBeTruthy()
    expect(screen.getByText('12')).toBeTruthy()
  })
  it('shows an error state with retry', async () => {
    svc.dashboard.mockRejectedValue(new Error('offline'))
    renderAt('/roots', [['/roots', <RootsHome />]])
    expect(await screen.findByText('Try again')).toBeTruthy()
  })
})

// ================================================================== onboarding
describe('first-time guided onboarding', () => {
  it('creates a tree starting with the member and adds only the relatives they know', async () => {
    svc.createTree.mockResolvedValue('t9')
    svc.tree.mockResolvedValue({ ...treeData('t9'), persons: [person('me9', 'Amira', { is_me: true })] })
    svc.savePerson.mockResolvedValue(person('me9', 'Amira', { is_me: true, middle_names: 'Noor' }))
    let k = 0
    svc.addRelative.mockImplementation(async () => ({ person_id: `p${++k}`, relationship_ids: [] }))
    renderAt('/roots/new', [['/roots/new', <TreeCreatePage />], ['/roots/trees/:treeId', <p>opened tree</p>]])
    fireEvent.change(screen.getByLabelText('Tree name'), { target: { value: 'Kassim family' } })
    fireEvent.click(screen.getByText('Continue'))
    expect((screen.getByLabelText('First name') as HTMLInputElement).value).toBe('Amira')
    expect((screen.getByLabelText('Surname / last name') as HTMLInputElement).value).toBe('Kassim')
    fireEvent.change(screen.getByLabelText('Middle name(s)'), {target:{value:'Noor'}})
    fireEvent.click(screen.getByText('Continue'))
    expect(screen.getByText('Add your relatives')).toBeTruthy()
    fireEvent.change(screen.getAllByLabelText('First name')[0], { target: { value: 'Rauf' } })
    fireEvent.change(screen.getAllByLabelText('First name')[2], { target: { value: 'Yusuf' } })
    fireEvent.click(screen.getByText('Continue'))
    fireEvent.click(screen.getByText('Create family tree'))
    expect(await screen.findByText('opened tree')).toBeTruthy()
    expect(svc.createTree).toHaveBeenCalledWith(expect.objectContaining({ name: 'Kassim family', self: expect.objectContaining({ given_name: 'Amira' }) }))
    expect(svc.savePerson).toHaveBeenCalledWith('t9','me9',expect.objectContaining({given_name:'Amira',middle_names:'Noor',surname:'Kassim',living_consent:'self'}),1)
    expect(svc.addRelative).toHaveBeenCalledTimes(2)
    expect(svc.addRelative.mock.calls[0][0]).toMatchObject({ anchor: 'me9', relation: 'parent', person: { given_name: 'Rauf' }, status: 'unconfirmed' })
    expect(svc.addRelative.mock.calls[1][0]).toMatchObject({ anchor: 'p1', relation: 'parent', person: { given_name: 'Yusuf' } })
  })
})

// ================================================================== interactive tree
const treeRoutes: [string, React.ReactNode][] = [['/roots/trees/:treeId', <TreeViewPage />], ['/roots/trees/:treeId/people/:personId', <p>person page</p>]]
describe('interactive family tree', () => {
  it('renders the tree with React Flow, persistent layout prefs and no runtime errors', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    svc.tree.mockResolvedValue(treeData())
    const { container } = renderAt('/roots/trees/t1', treeRoutes)
    await screen.findByTestId('tree-canvas')
    await waitFor(() => expect(container.querySelector('[aria-label^="Yusuf Kassim"]')).toBeTruthy())
    expect(container.querySelector('[aria-label^="Amira Kassim"]')).toBeTruthy()
    expect(screen.getByText('Current generation')).toBeTruthy()
    expect(screen.getByText('Grandparents')).toBeTruthy()
    await waitFor(() => expect(svc.saveLayout).toHaveBeenCalled(), { timeout: 2000 })
    expect(svc.saveLayout.mock.calls[0][1]).toMatchObject({ orientation: 'vertical', mode: 'all', focus: 'me' })
    expect(err.mock.calls.filter((c) => /destroy is not a function|not a function|Maximum update/.test(String(c[0])))).toEqual([])
  })
  it('draws a linked branch on its confirmed account record without copying people',async()=>{
    svc.tree.mockResolvedValue(treeData('t1','owner'))
    svc.accountBranches.mockResolvedValue([{person_id:'me',tree_id:'t2',tree_name:'Ismet family',other_person_id:'remote',can_open_full:false}])
    renderAt('/roots/trees/t1',treeRoutes)
    expect(await screen.findByText('1 confirmed account branch connections')).toBeTruthy()
    expect(await screen.findByRole('button',{name:'Open connected branch Ismet family'})).toBeTruthy()
    expect(svc.accountBranches).toHaveBeenCalledWith('t1')
    expect(svc.addRelative).not.toHaveBeenCalled()
    expect(svc.savePerson).not.toHaveBeenCalled()
  })
  it('searches, focuses a member and offers contextual actions; adding a parent calls the backend', async () => {
    svc.tree.mockResolvedValue(treeData())
    svc.addRelative.mockResolvedValue({ person_id: 'new', relationship_ids: ['rx'] })
    renderAt('/roots/trees/t1', treeRoutes)
    fireEvent.change(await screen.findByLabelText('Search family members'), { target: { value: 'yus' } })
    fireEvent.click(await screen.findByRole('option', { name: /Yusuf Kassim/ }))
    const add = await screen.findAllByText('Add parent')
    expect(screen.getAllByText('Add sibling').length).toBeGreaterThan(0)
    fireEvent.click(add[0])
    const sheet = await screen.findByRole('dialog', { name: /Add a parent · Yusuf Kassim/ })
    fireEvent.change(within(sheet).getAllByLabelText('First name')[0], { target: { value: 'Abu' } })
    fireEvent.change(within(sheet).getByLabelText('Middle name(s)'), { target: { value: 'Noor' } })
    fireEvent.change(within(sheet).getByLabelText('Maiden / birth surname'), { target: { value: 'Salleh' } })
    fireEvent.change(within(sheet).getByLabelText('Living status'), { target: { value: 'deceased' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add a parent' }))
    await waitFor(() => expect(svc.addRelative).toHaveBeenCalled())
    expect(svc.addRelative.mock.calls[0][0]).toMatchObject({ anchor: 'gf', relation: 'parent', person: { given_name: 'Abu', middle_names:'Noor', birth_surname:'Salleh', living_status:'deceased' }, subtype: 'biological' })
  })
  it('adding a sibling without recorded parents never invents a parent', async () => {
    svc.tree.mockResolvedValue(treeData())
    svc.addRelative.mockResolvedValue({ person_id: 'n', relationship_ids: [] })
    renderAt('/roots/trees/t1', treeRoutes)
    fireEvent.change(await screen.findByLabelText('Search family members'), { target: { value: 'yus' } })
    fireEvent.click(await screen.findByRole('option', { name: /Yusuf/ }))
    fireEvent.click((await screen.findAllByText('Add sibling'))[0])
    const sheet = await screen.findByRole('dialog', { name: /Add a sibling/ })
    expect(within(sheet).getByText(/no recorded parents/)).toBeTruthy()
    fireEvent.change(within(sheet).getAllByLabelText('First name')[0], { target: { value: 'Ibrahim' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add a sibling' }))
    await waitFor(() => expect(svc.addRelative).toHaveBeenCalled())
    expect(svc.addRelative.mock.calls[0][0]).toMatchObject({ relation: 'sibling', subtype: 'unspecified', sharedParents: [] })
  })
  it('editing a confirmed relationship as an editor offers dispute only', async () => {
    svc.tree.mockResolvedValue(treeData())
    renderAt('/roots/trees/t1', treeRoutes)
    fireEvent.change(await screen.findByLabelText('Search family members'), { target: { value: 'rauf' } })
    fireEvent.click(await screen.findByRole('option', { name: /Rauf/ }))
    fireEvent.click((await screen.findAllByText('Biological parent of Amira Kassim'))[0])
    const sheet = await screen.findByRole('dialog', { name: 'Relationship' })
    expect(within(sheet).getByText(/can only be changed by the tree owner/)).toBeTruthy()
  })
  it('permission-dependent controls: viewers cannot add or edit', async () => {
    svc.tree.mockResolvedValue(treeData('t1', 'viewer'))
    renderAt('/roots/trees/t1', treeRoutes)
    await screen.findByTestId('tree-canvas')
    expect(screen.queryByText('Add person')).toBeNull()
    fireEvent.change(screen.getByLabelText('Search family members'), { target: { value: 'yus' } })
    fireEvent.click(await screen.findByRole('option', { name: /Yusuf/ }))
    await screen.findAllByText('Recorded relationships')
    expect(screen.queryByText('Add parent')).toBeNull()
  })
  it('offers an accessible list view grouped by generation', async () => {
    svc.tree.mockResolvedValue(treeData())
    renderAt('/roots/trees/t1', treeRoutes)
    fireEvent.click(await screen.findByLabelText('Show as list'))
    const list = await screen.findByTestId('tree-list')
    expect(within(list).getByText('Grandparents')).toBeTruthy()
    expect(within(list).getByText('Amira Kassim')).toBeTruthy()
  })
  it('switching between family trees loads the new tree', async () => {
    svc.tree.mockImplementation(async (id: string) => treeData(id, 'editor', id === 't2' ? 'Salleh family' : 'Kassim family'))
    renderAt('/roots/trees/t1', treeRoutes)
    expect(await screen.findByText('Kassim family')).toBeTruthy()
    go('/roots/trees/t2')
    expect(await screen.findByText('Salleh family')).toBeTruthy()
    expect(svc.tree).toHaveBeenLastCalledWith('t2')
  })
  it('account switching remounts Kita Roots and clears private state', async () => {
    svc.tree.mockResolvedValue(treeData())
    const ui = () => (
      <MemoryRouter initialEntries={['/roots/trees/t1']}>
        <Routes>
          <Route path="/roots/trees/:treeId" element={<TreeViewPage />} />
        </Routes>
      </MemoryRouter>
    )
    const { rerender } = render(ui())
    fireEvent.change(await screen.findByLabelText('Search family members'), { target: { value: 'yus' } })
    fireEvent.click(await screen.findByRole('option', { name: /Yusuf/ }))
    await screen.findAllByText('Recorded relationships')
    app.session = { kind: 'user', user: { id: 'u2', name: 'Other', roles: [] } }
    rerender(ui())
    await waitFor(() => expect(svc.tree).toHaveBeenCalledTimes(2))
    await screen.findByTestId('tree-canvas')
    expect(screen.queryByText('Recorded relationships')).toBeNull()
  })
  it('shows an error state when the tree cannot be opened', async () => {
    svc.tree.mockRejectedValue(new Error('Family tree not found'))
    renderAt('/roots/trees/t1', treeRoutes)
    expect(await screen.findByText('Family tree not found')).toBeTruthy()
  })
  it('navigating away while loading is safe (stale responses ignored)', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    let resolve!: (v: unknown) => void
    svc.tree.mockReturnValue(new Promise((r) => (resolve = r)))
    const { unmount } = renderAt('/roots/trees/t1', treeRoutes)
    unmount()
    await act(async () => resolve(treeData()))
    expect(err).not.toHaveBeenCalled()
  })
})

// ================================================================== collaboration & discovery
describe('invitations, discovery and connections', () => {
  it('accepts a collaboration invitation', async () => {
    svc.inbox.mockResolvedValue({ invitations: [{ id: 'i1', role: 'editor', can_export: false, message: null, created_at: '', tree_name: 'Kassim family', from: 'Bilal' }], transfers: [], claims_to_confirm: [], claims_to_approve: [], subject_requests: [], link_requests: 0, comparisons: 0 })
    svc.respondInvitation.mockResolvedValue('t1')
    renderAt('/roots/invitations', [['/roots/invitations', <InvitationsPage />]])
    fireEvent.click(await screen.findByText('Accept'))
    await waitFor(() => expect(svc.respondInvitation).toHaveBeenCalledWith('i1', true))
  })
  it('shows potential shared ancestors with reasons (no percentages), dismisses and requests a connection', async () => {
    const s = {
      id: 's1', status: 'new', strength: 'strong', reasons: ['Matching full name', 'Similar birth year', 'Matching ancestral village or town'], created_at: '', family_key: 'k1', request_status: null,
      mine: { ...person('gf', 'Yusuf', { living_status: 'deceased', birth_year: 1920 }), tree_name: 'Kassim family' },
      candidate: { id: 'c1', given_name: 'Yoosuf', surname: 'Kasim', birth_year: 1921, ancestral_village: 'Slave Island' },
    }
    svc.suggestions.mockResolvedValue([s])
    svc.dismissSuggestion.mockResolvedValue(undefined)
    svc.requestLink.mockResolvedValue('l1')
    const { container } = renderAt('/roots/discover', [['/roots/discover', <DiscoverPage />]])
    expect(await screen.findByText('Matching full name')).toBeTruthy()
    expect(screen.getByText('Several strong matching details')).toBeTruthy()
    expect(container.textContent).not.toMatch(/\d+\s?%/)
    fireEvent.click(screen.getByText('Request connection'))
    const sheet = await screen.findByRole('dialog', { name: 'Request a family connection' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Send connection request' }))
    await waitFor(() => expect(svc.requestLink).toHaveBeenCalledWith('gf', 'c1', '', true))
    fireEvent.click(screen.getByText('Not the same person'))
    await waitFor(() => expect(svc.dismissSuggestion).toHaveBeenCalledWith('s1'))
  })
  it('relative search requires more than a surname (server message shown)', async () => {
    svc.trees.mockResolvedValue([])
    svc.discover.mockRejectedValue(new Error('Add a given name. A surname alone is weak evidence and is never used to suggest relatives.'))
    renderAt('/roots/discover?tab=search', [['/roots/discover', <DiscoverPage />]])
    fireEvent.change(await screen.findByLabelText('Surname'), { target: { value: 'Kassim' } })
    fireEvent.click(screen.getByText('Search discoverable ancestors'))
    expect(await screen.findByText(/surname alone is weak evidence/)).toBeTruthy()
  })
  it('finds a shared branch by surname even without shared ancestor records',async()=>{
    svc.directoryBranches.mockResolvedValue([{id:'branch-ismet',name:'Ismet family',contact_member_id:'member1',has_historical_records:false}])
    renderAt('/roots/discover?tab=directory&surname=Ismet',[['/roots/discover',<DiscoverPage/>]])
    expect(await screen.findByText('Ismet family')).toBeTruthy()
    expect(screen.getByText('Shared branch name; no historical records published yet')).toBeTruthy()
    expect(svc.directoryBranches).toHaveBeenCalledWith('Ismet')
    expect(screen.getByRole('link',{name:'View family branch'}).getAttribute('href')).toBe('/roots/directory/branch-ismet')
  })
  it('shows surname connection notice on an owner tree',async()=>{
    svc.tree.mockResolvedValue(treeData('t1','owner'))
    svc.branchMatches.mockResolvedValue([{id:'other',name:'Ismet family',contact_member_id:null,has_historical_records:false,matched_surname:'Ismet'}])
    renderAt('/roots/trees/t1',treeRoutes)
    fireEvent.click(await screen.findByText(/1 possible family surname connections/))
    expect(await screen.findByText('Possible surname connection: Ismet')).toBeTruthy()
    expect(svc.branchMatches).toHaveBeenCalledWith('t1')
  })
  it('tree-linking decision: target owner confirms the same person', async () => {
    svc.linkRequests.mockResolvedValue([{ id: 'l1', status: 'pending', thread: [{ side: 'source', body: 'Same Yusuf?', at: '' }], created_at: '', updated_at: '', direction: 'incoming', needs_my_decision: true, mine: person('gf', 'Yusuf', { tree_name: 'Kassim family' }), theirs: { id: 'x', given_name: 'Yoosuf', surname: 'Kasim', family: 'Yusuf family', requested_by: 'Bilal' } }])
    svc.respondLink.mockResolvedValue('approved')
    renderAt('/roots/connections', [['/roots/connections', <ConnectionsPage />]])
    expect(await screen.findByText(/Same Yusuf\?/)).toBeTruthy()
    fireEvent.click(screen.getByText('Confirm same person'))
    await waitFor(() => expect(svc.respondLink).toHaveBeenCalledWith('l1', 'approve', '', true))
  })
  it('confirmed connected trees and the authorised network view', async () => {
    svc.connections.mockResolvedValue([{ id: 'k1', status: 'confirmed', allow_comparison: true, confirmed_at: '', dispute_note: null, disputed_by: null, my_side_allows: true, can_manage: true, mine: person('gf', 'Yusuf', { tree_name: 'Kassim family' }), theirs: { id: 'x', given_name: 'Yoosuf', surname: 'Kasim', family: 'Yusuf family', owner_name: 'Bilal' } }])
    svc.network.mockResolvedValue({ trees: [{ id: 't1', name: 'Kassim family', role: 'owner', mine: true, people: 3, network_participation: false }], linked: [{ id: 't2', name: 'Yusuf family', owner_name: 'Bilal', mine: false, network_participation: true }], edges: [{ a: 't1', b: 't2', confirmed: 2, disputed: 0 }] })
    renderAt('/roots/connections?tab=confirmed', [['/roots/connections', <ConnectionsPage />]])
    expect(await screen.findByText(/Confirmed linked family record/)).toBeTruthy()
    expect(screen.getByText('Revoke connection')).toBeTruthy()
    go('/roots/connections?tab=network')
    expect(await screen.findByTestId('network-view')).toBeTruthy()
  })
})

// ================================================================== relationships
describe('relationship calculator and "How are we related?"', () => {
  it('calculates a multi-tree relationship and masks other families’ records', async () => {
    svc.trees.mockResolvedValue([treeInfo('t1', 'Kassim family')])
    svc.tree.mockResolvedValue(treeData())
    svc.calculate.mockResolvedValue({
      status: 'related', via: 'blood', code: 'cousin', pair: 'second cousins', term: 'second cousin', half: 'full', ga: 3, gb: 3, confirmed: true,
      explanation: 'Amira and Leila are recorded as second cousins because their grandfathers were brothers.',
      path: [{ node: { name: 'Amira Kassim' }, cross_tree: false, edge: 'parent:biological', dir: 'up' }, { node: { masked: true }, cross_tree: true, edge: 'parent:biological', dir: 'up' }, { node: { name: 'Leila Kassim' }, cross_tree: false, edge: null, dir: 'down' }],
      other_relationships: [],
    })
    renderAt('/roots/calculator?tree=t1&a=me', [['/roots/calculator', <CalculatorPage />]])
    await waitFor(() => expect(screen.getAllByLabelText('Person')[1].querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(screen.getAllByLabelText('Person')[1], { target: { value: 'gf' } })
    fireEvent.click(screen.getByText('Calculate relationship'))
    expect(await screen.findByText('Recorded family relationship found')).toBeTruthy()
    expect(screen.getByText('second cousins')).toBeTruthy()
    expect(screen.getByText(/grandfathers were brothers/)).toBeTruthy()
    expect(screen.getByText('A recorded ancestor in a connected family tree')).toBeTruthy()
    expect(screen.getByText(/never mean that people are unrelated/)).toBeTruthy()
    expect(svc.calculate).toHaveBeenCalledWith('me', 'gf')
  })
  it('comparison consent and result states (insufficient never means unrelated)', async () => {
    svc.comparisons.mockResolvedValue([
      { id: 'c1', status: 'pending', direction: 'incoming', other_name: 'Bilal', i_share_path: false, they_share_path: false, created_at: '', responded_at: null, computed_at: null },
      { id: 'c2', status: 'accepted', direction: 'outgoing', other_name: 'Nadia', i_share_path: false, they_share_path: false, created_at: '', responded_at: '', computed_at: null },
      { id: 'c3', status: 'accepted', direction: 'outgoing', other_name: 'Omar', i_share_path: false, they_share_path: false, created_at: '', responded_at: '', computed_at: null },
    ])
    svc.respondComparison.mockResolvedValue(undefined)
    svc.comparisonResult.mockImplementation(async (id: string) =>
      id === 'c2'
        ? { status: 'insufficient', via: 'none', explanation: 'There is not enough confirmed genealogy information to reach a conclusion.' }
        : { status: 'link_required', you_linked: false, they_linked: true, explanation: 'Both members need a confirmed link.' },
    )
    renderAt('/roots/related', [['/roots/related', <HowRelatedPage />]])
    fireEvent.click(await screen.findByText('I consent'))
    await waitFor(() => expect(svc.respondComparison).toHaveBeenCalledWith('c1', true, false))
    const cards = screen.getAllByTestId('comparison')
    fireEvent.click(within(cards[1]).getByText('Show how we are related'))
    expect(await within(cards[1]).findByText('Insufficient genealogy information')).toBeTruthy()
    // The disclaimer legitimately says missing records never mean people are unrelated; the result itself must never claim it.
    expect(cards[1].textContent).not.toMatch(/\b(you|they|you two) are (unrelated|not related)\b|\bno relationship\b/i)
    expect(cards[1].textContent).toMatch(/never mean that people are unrelated/)
    fireEvent.click(within(cards[2]).getByText('Show how we are related'))
    expect(await within(cards[2]).findByText('Account-to-record link required')).toBeTruthy()
  })
})

// ================================================================== matrimony integration
describe('Kita Matrimony shared-ancestor check', () => {
  const base = { available: true, i_allow: true, i_consented: false, they_consented: false, disclaimer: 'Genealogy records can be incomplete or inaccurate. This is not genetic testing, medical advice or a marriage-eligibility certificate, and it never guarantees that two people are unrelated.' }
  it('requires specific consent, then shows only a category and generation distance', async () => {
    svc.ancestorCheck.mockResolvedValueOnce({ ...base, outcome: 'consent_required', explanation: 'Both of you must consent to this specific check.' })
    svc.ancestorCheck.mockResolvedValueOnce({ ...base, i_consented: true, they_consented: true, outcome: 'shared_ancestor', category: 'second cousins', generations: { you: 3, them: 3 }, explanation: 'A shared biological ancestor is recorded 3 generations above you and 3 above them.' })
    svc.ancestorConsent.mockResolvedValue(undefined)
    render(<MemoryRouter><AncestorCheckPanel introId="x1" name="Aisha" /></MemoryRouter>)
    fireEvent.click(screen.getByText('Check'))
    fireEvent.click(await screen.findByText('I consent to this check with Aisha'))
    await waitFor(() => expect(svc.ancestorConsent).toHaveBeenCalledWith('x1', true))
    expect(await screen.findByText('Confirmed shared ancestor found in the recorded genealogy')).toBeTruthy()
    expect(screen.getByText('second cousins')).toBeTruthy()
    expect(screen.getByText(/not genetic testing/)).toBeTruthy()
    expect(screen.getByText(/separate from your compatibility score/)).toBeTruthy()
  })
  it('links to settings when the member has not enabled the check; shows unavailable after eligibility changes', async () => {
    svc.ancestorCheck.mockResolvedValueOnce({ ...base, i_allow: false, outcome: 'consent_required' })
    const { unmount } = render(<MemoryRouter><AncestorCheckPanel introId="x1" name="Aisha" /></MemoryRouter>)
    fireEvent.click(screen.getByText('Check'))
    expect(await screen.findByText(/Turn on the shared ancestor check/)).toBeTruthy()
    unmount()
    svc.ancestorCheck.mockResolvedValueOnce({ ...base, available: false, outcome: 'unavailable', explanation: 'The check is unavailable because the introduction or either member’s eligibility has changed.' })
    render(<MemoryRouter><AncestorCheckPanel introId="x1" name="Aisha" /></MemoryRouter>)
    fireEvent.click(screen.getByText('Check'))
    expect(await screen.findByText('Comparison unavailable')).toBeTruthy()
  })
})

// ================================================================== privacy & GEDCOM
describe('genealogy consent controls and GEDCOM import', () => {
  it('community discovery is an explicit consent toggle', async () => {
    svc.dashboard.mockResolvedValue(dash())
    svc.myClaims.mockResolvedValue([])
    svc.mySubjectRequests.mockResolvedValue([])
    svc.setDiscovery.mockResolvedValue(undefined)
    renderAt('/roots/privacy', [['/roots/privacy', <RootsPrivacyPage />]])
    const sw = await screen.findByRole('switch', { name: 'Community discovery' })
    expect(sw.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(sw)
    await waitFor(() => expect(svc.setDiscovery).toHaveBeenCalledWith(true))
  })
  it('previews a GEDCOM file before importing it', async () => {
    svc.trees.mockResolvedValue([])
    svc.import.mockResolvedValue({ tree_id: 't5', persons: 2, reused: 0, relationships: 1, skipped: 0, sources: 0, citations: 0 })
    renderAt('/roots/gedcom', [['/roots/gedcom', <ImportExportPage />]])
    const file = new File(['0 HEAD\n1 GEDC\n2 VERS 5.5.1\n0 @I1@ INDI\n1 NAME Yusuf /Kassim/\n1 DEAT Y\n0 @I2@ INDI\n1 NAME Rauf /Kassim/\n0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n0 TRLR\n'], 'kassim.ged', { type: 'text/plain' })
    fireEvent.change(await screen.findByLabelText('GEDCOM file'), { target: { files: [file] } })
    const preview = await screen.findByTestId('import-preview')
    expect(within(preview).getByText('GEDCOM 5.5.1', { exact: false })).toBeTruthy()
    expect(within(preview).getByText(/Yusuf Kassim → parent of Rauf Kassim/)).toBeTruthy()
    fireEvent.click(within(preview).getByRole('checkbox'))
    fireEvent.click(within(preview).getByText('Import 2 people'))
    expect(await screen.findByTestId('import-done')).toBeTruthy()
    expect(svc.import.mock.calls[0][0]).toBeNull()
    expect(svc.import.mock.calls[0][2].persons).toHaveLength(2)
    expect(svc.import.mock.calls[0][2].relationships).toEqual([{ a: 'I1', b: 'I2', kind: 'parent_of', subtype: 'biological' }])
  })
})
