import {DISTRICTS} from '@/data/districts'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { KeyRound, Lock, Mail, MailCheck, UserRound } from 'lucide-react'
import { ageFromBirthDate, EMPLOYMENT_OPTIONS, registrationErrors, validEmailCode } from '@/lib/registration'
import { Select } from '@/components/ui/FormBits'
import { useApp } from '@/app/AppContext'
import { authService, EmailNotConfirmedError } from '@/services/auth'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { GoldRule } from '@/components/brand/Songket'
import { AuthLayout } from './AuthLayout'

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)
const strongEnough = (p: string) => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p)

function FormError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-2xl border border-red-400/30 bg-red-400/5 px-4 py-3 text-sm text-red-300 light:text-red-700">
      {message}
    </p>
  )
}

function FormNotice({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="status" className="rounded-2xl border hairline-gold bg-gold/5 px-4 py-3 text-sm text-pearl">
      {message}
    </p>
  )
}

/** Counts down so resend buttons respect Supabase's email rate limits. */
function useCooldown() {
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!left) return
    const t = setTimeout(() => setLeft((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [left])
  return [left, () => setLeft(60)] as const
}

export function Login() {
  const { refreshSession, enterGuest } = useApp()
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
    if (!password) next.password = 'Enter your password.'
    setErrors(next)
    if (Object.keys(next).length) return
    setLoading(true)
    try {
      await authService.signIn(email.trim(), password)
      await refreshSession()
      nav((location.state as { from?: string } | null)?.from ?? '/', { replace: true })
    } catch (err) {
      if (err instanceof EmailNotConfirmedError) return nav('/auth/verify', { state: { email: err.email } })
      setErrors({ form: (err as Error).message })
    } finally {
      setLoading(false)
    }
  }

  const guest = () => {
    enterGuest()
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
        <Link to="/auth/forgot" state={{ email }} className="-mt-1 self-end text-[0.8rem] text-gold">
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
  const { refreshSession } = useApp()
  const nav = useNavigate()
  const [form, setForm] = useState({ firstName: '', middleName: '', surname: '', email: '', password: '', confirm: '', phone: '+94 ', city: '', district: '', dateOfBirth: '', employment: '', occupation: '', adult: false, terms: false })
  const [step,setStep]=useState(0)
  const age=ageFromBirthDate(form.dateOfBirth)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const next: Record<string, string> = {}
    const fullName=[form.firstName,form.middleName,form.surname].map(v=>v.trim()).filter(Boolean).join(' ')
    if (!form.firstName.trim()) next.firstName = 'Enter your first name.'
    if (!form.surname.trim()) next.surname = 'Enter your surname.'
    if (fullName.length > 120) next.firstName = 'Use no more than 120 characters for your full name.'
    if (!emailOk(form.email)) next.email = 'Enter a valid email address.'
    if (!strongEnough(form.password)) next.password = 'Use at least 8 characters, including a letter and a number.'
    if (form.confirm!==form.password) next.confirm='Passwords do not match.'
    Object.assign(next,registrationErrors(form))
    if (!form.adult) next.adult = 'You must be 18 or older to join.'
    if (!form.terms) next.terms = 'Please accept the community guidelines.'
    const keys=step===0?['firstName','middleName','surname','email','phone','password','confirm']:step===1?['dateOfBirth','city','district','adult']:['employment','occupation','terms']
    if(step<2){
      const errors=Object.fromEntries(Object.entries(next).filter(([k])=>keys.includes(k)))
      setErrors(errors)
      if(!Object.keys(errors).length){setStep(n=>n+1);window.scrollTo(0,0)}
      return
    }
    setErrors(next)
    if(Object.keys(next).length){
      if(['firstName','middleName','surname','email','phone','password','confirm'].some(k=>next[k]))setStep(0)
      else if(next.dateOfBirth||next.city||next.district||next.adult)setStep(1)
      window.scrollTo(0,0)
      return
    }
    setLoading(true)
    try {
      const email = form.email.trim()
      const signedIn = await authService.signUp(fullName, email, form.password, {firstName:form.firstName,middleName:form.middleName,surname:form.surname,phone:form.phone,dateOfBirth:form.dateOfBirth,employment:form.employment,occupation:form.occupation,city:form.city,district:form.district})
      if (signedIn) {
        await refreshSession()
        nav('/', { replace: true })
      } else {
        nav('/auth/verify', { replace: true, state: { email, fresh: true } })
      }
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
      subtitle="Your community profile is visible to members. Matrimonial and family records stay private unless you choose otherwise."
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
        <p className="text-sm font-medium text-gold">Step {step+1} of 3 · {['Account','Personal details','Education & work'][step]}</p>
        <div className="grid grid-cols-3 gap-2" aria-label="Registration progress">{[0,1,2].map(i=><span key={i} className={`h-1.5 rounded-full ${i<=step?'bg-gold':'bg-gunmetal'}`}/>)}</div>
        {step===0&&<>
        <Field label="First name" maxLength={80} autoComplete="given-name" icon={<UserRound className="size-4" />} value={form.firstName} onChange={e=>setForm({...form,firstName:e.target.value})} error={errors.firstName}/>
        <Field label="Middle name(s)" maxLength={120} autoComplete="additional-name" value={form.middleName} onChange={e=>setForm({...form,middleName:e.target.value})} error={errors.middleName}/>
        <Field label="Surname / last name" maxLength={80} autoComplete="family-name" value={form.surname} onChange={e=>setForm({...form,surname:e.target.value})} error={errors.surname}/>
        <Field label="Email address" type="email" autoComplete="email" icon={<Mail className="size-4" />} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errors.email} />
        <Field label="Mobile number (private)" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="+94 7X XXX XXXX" hint="Enter your number after +94, or replace the code for an overseas number." value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} error={errors.phone}/>
        <Field label="Password" type="password" autoComplete="new-password" icon={<Lock className="size-4" />} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} error={errors.password} hint="At least 8 characters, with a letter and a number." />
        <Field label="Confirm password" type="password" autoComplete="new-password" value={form.confirm} onChange={e=>setForm({...form,confirm:e.target.value})} error={errors.confirm}/>
        </>}
        {step===1&&<>
          <Field label="Date of birth (private)" type="date" autoComplete="bday" value={form.dateOfBirth} onChange={e=>setForm({...form,dateOfBirth:e.target.value})} error={errors.dateOfBirth} hint={age===null?'Used to calculate your age.':`Age: ${age}`}/>
          <Field label="City / town (private)" autoComplete="address-level2" maxLength={100} value={form.city} onChange={e=>setForm({...form,city:e.target.value})} error={errors.city}/>
          <Select label="District" value={form.district} onChange={district=>setForm({...form,district})} options={[...DISTRICTS,'Outside Sri Lanka']} placeholder="Choose district" error={errors.district}/>
          {check('adult','I confirm I am 18 years of age or older.')}
          <p className="text-xs text-silver">Your phone number, birth date and city stay private. District visibility can be managed in profile settings. Janazah alerts are on by default; change them in Notifications.</p>
        </>}
        {step===2&&<>
          <Select label="Current status" value={form.employment} onChange={v=>setForm({...form,employment:v,occupation:''})} options={[...EMPLOYMENT_OPTIONS]} placeholder="Choose your status" error={errors.employment}/>
          <Field label={form.employment==='Student'?'Course or field of study (optional)':'Occupation'} value={form.occupation} maxLength={100} onChange={e=>setForm({...form,occupation:e.target.value})} error={errors.occupation}/>
          <p className="text-xs text-silver">These are private, self-declared account details. They are not automatically added to Matrimony.</p>
          {check('terms', 'I agree to the community guidelines and privacy policy.')}
        </>}
        <div className="flex gap-3">
          {step>0&&<Button type="button" variant="outline" disabled={loading} onClick={()=>{setStep(n=>n-1);window.scrollTo(0,0)}}>Back</Button>}
          <Button type="submit" size="lg" className="flex-1" loading={loading}>{step<2?'Continue':'Create account'}</Button>
        </div>
      </form>
    </AuthLayout>
  )
}

function EmailDeliveryHint() {
  return (
    <p className="text-center text-sm leading-relaxed text-silver">
      Didn’t get the email? Check your <strong className="font-medium text-pearl">Spam or Junk</strong> folder.
      If you find the Kita Melayu email there, mark it as “Not spam”.
    </p>
  )
}

export function VerifyEmail() {
  const { session, refreshSession } = useApp()
  const nav = useNavigate()
  const state = useLocation().state as { email?: string; fresh?: boolean } | null
  const [email, setEmail] = useState(state?.email ?? session?.user?.email ?? '')
  const knownEmail = !!(state?.email ?? session?.user?.email)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const [cooldown, startCooldown] = useCooldown()

  // Already verified (e.g. confirmed via the email link in this browser).
  useEffect(() => {
    if (session?.user?.emailVerified) nav('/', { replace: true })
  }, [session, nav])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!emailOk(email)) return setError('Enter the email you registered with.')
    setLoading(true)
    setError(undefined)
    try {
      await authService.verifyEmail(email.trim(), code)
      await refreshSession()
      nav('/', { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const resend = async () => {
    if (!emailOk(email)) return setError('Enter the email you registered with.')
    setResending(true)
    setError(undefined)
    try {
      await authService.resendVerification(email.trim())
      setNotice(`A new verification email is on its way to ${email.trim()}.`)
      startCooldown()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setResending(false)
    }
  }

  return (
    <AuthLayout
      back="/auth/login"
      title="Verify your email"
      subtitle={knownEmail ? `Enter the 6- or 8-digit code we sent to ${email}, or open the link in the email.` : 'Enter your email and the 6- or 8-digit code we sent you, or open the link in the email.'}
    >
      <div className="mb-8 grid size-14 place-items-center rounded-full border hairline-gold text-gold">
        <MailCheck className="size-5" strokeWidth={1.5} />
      </div>
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <FormNotice message={notice} />
        {!knownEmail && <Field label="Email address" type="email" autoComplete="email" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} />}
        <Field
          label="Verification code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={8}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          error={error}
          className="[&_input]:tracking-[0.5em] [&_input]:font-display"
        />
        <Button type="submit" size="lg" block loading={loading} disabled={!validEmailCode(code)}>
          Verify
        </Button>
        <EmailDeliveryHint />
        <button type="button" onClick={resend} disabled={resending || cooldown > 0} className="text-sm text-gold disabled:text-silver">
          {cooldown > 0 ? `Resend available in ${cooldown}s` : resending ? 'Sending…' : 'Resend verification email'}
        </button>
        <Link to="/auth/login" className="text-center text-sm text-silver hover:text-pearl">
          Verified via the link? Sign in
        </Link>
      </form>
    </AuthLayout>
  )
}

export function ForgotPassword() {
  const initial = (useLocation().state as { email?: string } | null)?.email ?? ''
  const [email, setEmail] = useState(initial)
  const [error, setError] = useState<string>()
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [cooldown, startCooldown] = useCooldown()

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!emailOk(email)) return setError('Enter a valid email address.')
    setError(undefined)
    setLoading(true)
    try {
      await authService.requestPasswordReset(email.trim())
      setSent(true)
      startCooldown()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout back="/auth/login" title={sent ? 'Check your inbox' : 'Reset password'} subtitle={sent ? `If an account exists for ${email}, a secure reset link is on its way. Use this same browser to open the link.` : 'Enter the email linked to your membership.'}>
      {sent ? (
        <div className="flex flex-col gap-4">
          <FormError message={error} />
          <EmailDeliveryHint />
          <Link to="/auth/login">
            <Button size="lg" block variant="outline">
              Back to sign in
            </Button>
          </Link>
          <button type="button" onClick={() => submit()} disabled={cooldown > 0 || loading} className="text-sm text-gold disabled:text-silver">
            {cooldown > 0 ? `Resend available in ${cooldown}s` : 'Send the link again'}
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <Field label="Email address" type="email" autoComplete="email" icon={<Mail className="size-4" />} value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
          <Button type="submit" size="lg" block loading={loading}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}

/** Reached from the password-reset email link (a temporary recovery session). */
export function ResetPassword() {
  const { session, clearRecovery, refreshSession } = useApp()
  const nav = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({})
  const [loading, setLoading] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const next: typeof errors = {}
    if (!strongEnough(password)) next.password = 'Use at least 8 characters, including a letter and a number.'
    if (password !== confirm) next.confirm = 'Passwords do not match.'
    setErrors(next)
    if (Object.keys(next).length) return
    setLoading(true)
    try {
      await authService.updatePassword(password)
      clearRecovery()
      await refreshSession()
      nav('/', { replace: true })
    } catch (err) {
      setErrors({ form: (err as Error).message })
    } finally {
      setLoading(false)
    }
  }

  if (session?.kind !== 'user') {
    return (
      <AuthLayout back="/auth/login" title="Link expired" subtitle="This reset link is no longer valid. Links expire after a short time and work only on the device that requested them.">
        <Link to="/auth/forgot" onClick={clearRecovery}>
          <Button size="lg" block>
            Request a new link
          </Button>
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Choose a new password" subtitle={`For ${session.user.email}.`}>
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <FormError message={errors.form} />
        <Field label="New password" type="password" autoComplete="new-password" icon={<KeyRound className="size-4" />} value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} />
        <Field label="Confirm password" type="password" autoComplete="new-password" icon={<Lock className="size-4" />} value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
        <Button type="submit" size="lg" block loading={loading}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  )
}
