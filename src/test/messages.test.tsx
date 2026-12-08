import { Component, type ReactNode } from 'react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// ---------------------------------------------------------------- mocks
const realtime: { handler?: (p: { new: { conversation_id: string } }) => void; removed: number; subscribed: number } = { removed: 0, subscribed: 0 }
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async()=>({data:false,error:null})),
    channel: () => {
      const ch = {
        on: (_t: string, _f: unknown, h: (p: { new: { conversation_id: string } }) => void) => {
          realtime.handler = h
          return ch
        },
        subscribe: () => {
          realtime.subscribed++
          return ch
        },
      }
      return ch
    },
    removeChannel: () => {
      realtime.removed++
      return Promise.resolve('ok')
    },
  },
  friendlyError: (e: Error) => e,
}))
const session = { kind: 'user', user: { id: 'u1', name: 'Test', roles: [] } }
vi.mock('@/app/AppContext', () => ({ useApp: () => ({ session, signOut: vi.fn() }), initialsOf: () => 'T' }))

type Msg = { id: string; mine: boolean; body: string; created_at: string }
let store: Record<string, Msg[]> = {}
let eligible = true
const info = (id: string) => ({
  id,
  introduction_id: 'x-' + id,
  status: 'active',
  started_at: '2026-01-01T00:00:00Z',
  closed: false,
  can_send: eligible,
  blocked_reason: eligible ? null : 'you_not_eligible',
  profile: { public_id: 'p-' + id, first_name: 'Aisha', age: 28, identity_verified: true },
  i_share_photos: false,
  they_share_photos: false,
  their_last_read_at: null,
})
vi.mock('@/services/matrimony', () => ({
  matrimonyService: {
    conversation: vi.fn(async (id: string) => info(id)),
    messages: vi.fn(async (id: string) => [...(store[id] ?? [])]),
    markRead: vi.fn(async () => {}),
    send: vi.fn(async (id: string, body: string) => {
      store[id] = [...(store[id] ?? []), { id: 'm' + Math.random(), mine: true, body, created_at: new Date().toISOString() }]
      return 'ok'
    }),
    conversations: vi.fn(async () => []),
    unreadTotal: vi.fn(async () => 0),
  },
}))

import { Thread } from '@/screens/messages/Messages'

class Boundary extends Component<{ children: ReactNode; onError: (e: unknown) => void }, { err: unknown }> {
  state = { err: null as unknown }
  static getDerivedStateFromError(err: unknown) {
    return { err }
  }
  componentDidCatch(err: unknown) {
    this.props.onError(err)
  }
  render() {
    return this.state.err ? <p>crashed</p> : this.props.children
  }
}

let nav: ReturnType<typeof useNavigate>
function Nav() {
  nav = useNavigate()
  return null
}

describe('private messaging thread', () => {
  const errors: unknown[] = []
  beforeEach(() => {
    errors.length = 0
    realtime.removed = 0
    realtime.subscribed = 0
    store = { c1: [{ id: 'a', mine: false, body: 'Assalamu alaikum', created_at: '2026-01-01T10:00:00Z' }], c2: [{ id: 'b', mine: false, body: 'Second conversation', created_at: '2026-01-01T10:00:00Z' }] }
    // Current Chromium returns a Promise from scrollIntoView() (CSSOM View "promise-returning scroll").
    Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as unknown as Element['scrollIntoView']
  })
  afterEach(cleanup)

  const mount = (path = '/messages/c1') =>
    render(
      <Boundary onError={(e) => errors.push(e)}>
        <MemoryRouter initialEntries={[path]}>
          <Nav />
          <Routes>
            <Route path="/messages/:id" element={<Thread />} />
            <Route path="/messages" element={<p>inbox</p>} />
          </Routes>
        </MemoryRouter>
      </Boundary>,
    )

  it('opens, receives a realtime message and sends without crashing', async () => {
    mount()
    await screen.findByText('Assalamu alaikum')
    store.c1.push({ id: 'c', mine: false, body: 'How are you?', created_at: '2026-01-01T10:05:00Z' })
    await act(async () => realtime.handler?.({ new: { conversation_id: 'c1' } }))
    await screen.findByText('How are you?')
    const input = screen.getByLabelText('Message') as HTMLInputElement
    await act(async () => {
      input.value = ''
    })
    const { fireEvent } = await import('@testing-library/react')
    fireEvent.change(input, { target: { value: 'Wa alaikum assalam' } })
    fireEvent.submit(input.closest('form')!)
    await screen.findByText('Wa alaikum assalam')
    await waitFor(() => expect(store.c1.length).toBe(3))
    expect(errors).toEqual([])
    expect(screen.queryByText('crashed')).toBeNull()
  })

  it('shows an ineligible conversation as read-only with its history', async () => {
    eligible = false
    mount()
    await screen.findByText('Assalamu alaikum')
    await screen.findByText(/Messaging opens once your matrimonial profile is approved/)
    expect(screen.queryByLabelText('Message')).toBeNull()
    expect(errors).toEqual([])
    eligible = true
  })

  it('survives rapid navigation between conversations and cleans up realtime subscriptions', async () => {
    mount()
    await screen.findByText('Assalamu alaikum')
    await act(async () => nav('/messages/c2'))
    await act(async () => nav('/messages/c1'))
    await act(async () => nav('/messages/c2'))
    await screen.findByText('Second conversation')
    expect(screen.queryByText('Assalamu alaikum')).toBeNull()
    await act(async () => nav('/messages'))
    await screen.findByText('inbox')
    expect(errors).toEqual([])
    expect(realtime.removed).toBe(realtime.subscribed)
  })
})
