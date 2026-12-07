import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { Outlet, RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

const handlers: Record<string, () => void> = {}
vi.mock('@/lib/supabase', () => ({
  supabase: {
    channel: () => {
      const ch = {
        on: (_t: string, f: { table: string }, h: () => void) => {
          handlers[f.table] = h
          return ch
        },
        subscribe: () => ch,
      }
      return ch
    },
    removeChannel: () => Promise.resolve('ok'),
  },
  friendlyError: (e: Error) => e,
}))
const state = { session: { kind: 'user', user: { id: 'u1', roles: [] } } as { kind: string; user: { id: string; roles: string[] } } | null }
vi.mock('@/app/AppContext', () => ({ useApp: () => ({ session: state.session }), initialsOf: () => 'T' }))
let unread: Record<string, number> = { u1: 4, u2: 0 }
vi.mock('@/services/matrimony', () => ({ matrimonyService: { unreadTotal: vi.fn(async () => unread[state.session?.user.id ?? ''] ?? 0) } }))
vi.mock('@/services/community', () => ({ communityService: { unread: vi.fn(async () => 0) } }))
vi.mock('@/services/notifications', () => ({ notificationService: { unreadCount: vi.fn(async () => 0) } }))
vi.mock('@/services/events', () => ({ eventService: { nudgeReminders: vi.fn(async () => {}) } }))

import { RouteError } from '@/components/layout/RouteError'
import { MESSAGES_READ_EVENT, NotificationsProvider, useNotifications } from '@/app/Notifications'
import { matrimonyService } from '@/services/matrimony'

afterEach(cleanup)

describe('application error boundary', () => {
  it('shows a branded page inside the shell with a way back to the module', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Boom = () => {
      throw new Error('secret database detail')
    }
    const router = createMemoryRouter(
      [{ path: '/', element: <div><p>SHELL</p><Outlet /></div>, children: [{ ErrorBoundary: RouteError, children: [{ path: 'messages/:id', Component: Boom }, { path: 'messages', element: <p>inbox</p> }] }] }],
      { initialEntries: ['/messages/c1'] },
    )
    render(<RouterProvider router={router} />)
    await screen.findByText('Something went wrong')
    expect(screen.getByText('SHELL')).toBeTruthy() // the rest of the app keeps working
    expect(screen.getByText('Return to Home')).toBeTruthy()
    expect(screen.getByText('Back to Messages')).toBeTruthy()
    expect(screen.queryByText('Unexpected Application Error!')).toBeNull()
    // Raw details are only inside the development diagnostics disclosure, never in the main message.
    expect(screen.getByText(/We could not show this page/).textContent).not.toMatch(/secret/)
  })
})

function Badge() {
  const { unreadMessages } = useNotifications()
  return <p>unread:{unreadMessages}</p>
}

describe('unread message badge', () => {
  it('shows the real server count, refreshes on realtime events and after reading, and resets on account change', async () => {
    const view = render(
      <NotificationsProvider>
        <Badge />
      </NotificationsProvider>,
    )
    await screen.findByText('unread:4')
    unread.u1 = 6
    await act(async () => handlers.message_events?.())
    await screen.findByText('unread:6')
    unread.u1 = 0
    await act(async () => window.dispatchEvent(new Event(MESSAGES_READ_EVENT)))
    await screen.findByText('unread:0')
    unread = { u1: 3, u2: 2 }
    state.session = { kind: 'user', user: { id: 'u2', roles: [] } }
    view.rerender(
      <NotificationsProvider>
        <Badge />
      </NotificationsProvider>,
    )
    await waitFor(() => expect(screen.getByText('unread:2')).toBeTruthy()) // the new account's count, never the previous one
    state.session = null
    view.rerender(
      <NotificationsProvider>
        <Badge />
      </NotificationsProvider>,
    )
    await screen.findByText('unread:0')
  })
})

it('ignores unread results from a previous account after a switch', async () => {
  state.session={kind:'user',user:{id:'u1',roles:[]}}
  unread={u1:9,u2:2}
  let finish!:(n:number)=>void
  vi.mocked(matrimonyService.unreadTotal).mockImplementationOnce(()=>new Promise<number>(resolve=>{finish=resolve}))
  const view=render(<NotificationsProvider><Badge/></NotificationsProvider>)
  await waitFor(()=>expect(finish).toBeTypeOf('function'))
  state.session={kind:'user',user:{id:'u2',roles:[]}}
  view.rerender(<NotificationsProvider><Badge/></NotificationsProvider>)
  await screen.findByText('unread:2')
  await act(async()=>finish(9))
  expect(screen.getByText('unread:2')).toBeTruthy()
  expect(screen.queryByText('unread:9')).toBeNull()
})
