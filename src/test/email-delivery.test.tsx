import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { ForgotPassword, VerifyEmail } from '@/screens/auth/AuthScreens'
import { authService } from '@/services/auth'

vi.mock('@/app/AppContext', () => ({ useApp: () => ({ session: null }) }))
vi.mock('@/services/auth', () => ({
  authService: { requestPasswordReset: vi.fn(), resendVerification: vi.fn() },
  EmailNotConfirmedError: class extends Error {},
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const email = 'member@example.invalid'
const hint = /Spam or Junk/i

it('keeps the spam reminder visible after signup and resending a code', async () => {
  render(<MemoryRouter initialEntries={[{ pathname: '/auth/verify', state: { email, fresh: true } }]}><VerifyEmail /></MemoryRouter>)
  expect(screen.getByText(hint)).toBeTruthy()
  expect(screen.getByText(/Not spam/i)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }))
  await screen.findByText(/Resend available in/)
  expect(authService.resendVerification).toHaveBeenCalledWith(email)
  expect(screen.getAllByText(hint)).toHaveLength(1)
})

it('shows the reset reminder only after the request succeeds, without confirming account existence', async () => {
  render(<MemoryRouter><ForgotPassword /></MemoryRouter>)
  expect(screen.queryByText(hint)).toBeNull()
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: email } })
  vi.mocked(authService.requestPasswordReset).mockRejectedValueOnce(new Error('Try again later'))
  fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
  await screen.findByText('Try again later')
  expect(screen.queryByText(hint)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
  await screen.findByText(hint)
  expect(screen.getByText(/If an account exists/)).toBeTruthy()
  expect(screen.getByText(/Not spam/i)).toBeTruthy()
  expect(authService.requestPasswordReset).toHaveBeenCalledWith(email)
})
