import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Lock, Mail, MailCheck, UserRound } from 'lucide-react'
import { useApp } from '@/app/AppContext'
import { authService } from '@/services/auth'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { GoldRule } from '@/components/brand/Songket'
import { AuthLayout } from './AuthLayout'

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

function FormError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">
      {message}
    </p>
  )
}

export function Login() {
  const { setSession } = useApp()
  const nav = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({})
  const [loading, setLoading] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const next: typeof errors = {}
    if (!emailOk(email)) next.email = 'Enter a valid email address.'
    if (password.length < 8) next.password = 'Password must be at least 8 characters.'
    setErrors(next)
    if (Object.keys(next).length) return
    setLoading(true)
    try {
      setSession(await authService.signIn(email, password))
      nav((location.state as { from?: string } | null)?.from ?? '/', { replace: true })
    } catch (err) {
      setErrors({ form: (err as Error).message })
    } finally {
      setLoading(false)
    }
  }

  const guest = () => {
    setSession(authService.continueAsGuest())
    nav('/', { replace: true })
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to your Kita Melayu membership."
      footer={
        <>
          New to Kita Melayu?{' '}
          <Link to="/auth/register" className="font-medium text-gold">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <FormError message={errors.form} />
        <Field label="Email address" type="email" autoComplete="email" inputMode="email" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} placeholder="you@example.com" />
        <Field label="Password" type="password" autoComplete="current-password" icon={<Lock className="size-4" />} value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} placeholder="••••••••" />
        <Link to="/auth/forgot" className="-mt-1 self-end text-[0.8rem] text-gold">
          Forgot password?
        </Link>
        <Button type="submit" size="lg" block loading={loading}>
          Sign in
        </Button>
      </form>
      <GoldRule className="my-8" />
      <Button variant="ghost" block onClick={guest} className="border border-gunmetal">
        Continue as guest
      </Button>
      <p className="mt-4 text-center text-xs leading-relaxed text-silver">Guests can view public community content. Matrimony and messaging require a verified membership.</p>
    </AuthLayout>
  )
}

export function Register() {
  const { setSession } = useApp()
  const nav = useNavigate()
  const [form, setForm] = useState({ name: '', email: '', password: '', adult: false, terms: false })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const next: Record<string, string> = {}
    if (form.name.trim().length < 2) next.name = 'Please enter your full name.'
    if (!emailOk(form.email)) next.email = 'Enter a valid email address.'
    if (form.password.length < 8) next.password = 'Use at least 8 characters.'
    if (!form.adult) next.adult = 'You must be 18 or older to join.'
    if (!form.terms) next.terms = 'Please accept the community guidelines.'
    setErrors(next)
    if (Object.keys(next).length) return
    setLoading(true)
    try {
      setSession(await authService.signUp(form.name.trim(), form.email, form.password))
      nav('/auth/verify', { replace: true })
    } catch (err) {
      setErrors({ form: (err as Error).message })
    } finally {
      setLoading(false)
    }
  }

  const check = (key: 'adult' | 'terms', label: string) => (
    <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-silver">
      <input type="checkbox" checked={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} className="mt-0.5 size-4 shrink-0 accent-[var(--km-gold)]" />
      <span>
        {label}
        {errors[key] && <span className="mt-1 block text-xs text-red-300 light:text-red-700">{errors[key]}</span>}
      </span>
    </label>
  )

  return (
    <AuthLayout
      back="/auth/login"
      title="Become a member"
      subtitle="Your community profile is public. Matrimonial and family records stay private unless you choose otherwise."
      footer={
        <>
          Already a member?{' '}
          <Link to="/auth/login" className="font-medium text-gold">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <FormError message={errors.form} />
        <Field label="Full name" autoComplete="name" icon={<UserRound className="size-4" />} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} />
        <Field label="Email address" type="email" autoComplete="email" icon={<Mail className="size-4" />} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errors.email} />
        <Field label="Password" type="password" autoComplete="new-password" icon={<Lock className="size-4" />} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} error={errors.password} hint="At least 8 characters." />
        <div className="flex flex-col gap-3 pt-1">
          {check('adult', 'I confirm I am 18 years of age or older.')}
          {check('terms', 'I agree to the community guidelines and privacy policy.')}
        </div>
        <Button type="submit" size="lg" block loading={loading} className="mt-2">
          Create account
        </Button>
      </form>
    </AuthLayout>
  )
}

export function VerifyEmail() {
  const { session, setSession } = useApp()
  const nav = useNavigate()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [resent, setResent] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(undefined)
    try {
      setSession(await authService.verifyEmail(code))
      nav('/', { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout back="/auth/register" title="Verify your email" subtitle={`We sent a 6-digit code to ${session?.user?.email ?? 'your email'}.`}>
      <div className="mb-8 grid size-14 place-items-center rounded-full border hairline-gold text-gold">
        <MailCheck className="size-5" strokeWidth={1.5} />
      </div>
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <Field
          label="Verification code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          error={error}
          hint="Demo: any 6 digits will verify."
          className="[&_input]:tracking-[0.5em] [&_input]:font-display"
        />
        <Button type="submit" size="lg" block loading={loading}>
          Verify
        </Button>
        <button type="button" onClick={() => setResent(true)} className="text-sm text-gold">
          {resent ? 'A new code is on its way' : 'Resend code'}
        </button>
      </form>
    </AuthLayout>
  )
}

export function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string>()
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!emailOk(email)) return setError('Enter a valid email address.')
    setError(undefined)
    setLoading(true)
    await authService.requestPasswordReset(email)
    setLoading(false)
    setSent(true)
  }

  return (
    <AuthLayout back="/auth/login" title={sent ? 'Check your inbox' : 'Reset password'} subtitle={sent ? `If an account exists for ${email}, a secure reset link is on its way.` : 'Enter the email linked to your membership.'}>
      {sent ? (
        <Link to="/auth/login">
          <Button size="lg" block variant="outline">
            Back to sign in
          </Button>
        </Link>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <Field label="Email address" type="email" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
          <Button type="submit" size="lg" block loading={loading}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}
