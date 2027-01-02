'use client'

import { useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { signupHref, signupPlan, requestAccessHref, type SignupPlan } from '@/lib/launchPolicy'
import PublicBrand from './PublicBrand'
import './entry.css'

const messages:Record<string,string> = {
  email_not_verified: 'Confirm your email using the link in your inbox before signing in.',
  auth_callback_error: 'Your link is invalid or has expired. Request a new link or sign in.',
  auth_invalid_link: 'Your link is invalid or has expired. Request a new link or sign in.',
  session_expired: 'Your session expired. Please sign in again.',
}
type EntryProps = {start?:boolean;ready:boolean;reason?:string;plan?:SignupPlan}

export default function EntryForm({start=false, ready, reason, plan='free'}:EntryProps) {
  const [interest,setInterest] = useState<SignupPlan>(plan)
  const [pending,setPending] = useState(false)
  const [unavailable,setUnavailable] = useState(false)
  const [visible,setVisible] = useState(false)
  const [error,setError] = useState(reason && Object.prototype.hasOwnProperty.call(messages,reason) ? messages[reason] : '')
  const closed = start && (!ready || unavailable)
  const login = interest === 'free' ? '/login' : '/login?plan=' + interest
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || closed) return
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') || '').trim()
    const password = String(form.get('password') || '')
    const name = String(form.get('name') || '').trim()
    const company = String(form.get('company') || '').trim()
    if (start && !name) return setError('Enter your name.')
    setPending(true)
    setError('')
    try {
      const db = createClient()
      if (start) {
        const result = await db.auth.signUp({email,password,options:{
          data:{name, company, cpmreview_plan:signupPlan(interest), cpmreview_signup:'public'},
          emailRedirectTo:window.location.origin + '/auth/callback',
        }})
        if (result.error) {
          if (result.error.code==='signup_disabled' || /signups? (?:are )?not allowed/i.test(result.error.message)) {
            setUnavailable(true)
            setPending(false)
            return
          }
          throw new Error(result.error.message)
        }
        if (!result.data.session || !result.data.user?.email_confirmed_at) {
          if (result.data.session) await db.auth.signOut({scope:'local'})
          window.location.assign('/auth/check-email?email='+encodeURIComponent(email))
          return
        }
        window.location.replace('/free')
        return
      }
      const result = await db.auth.signInWithPassword({email,password})
      if (result.error) throw new Error(result.error.message)
      if (!result.data.user?.email_confirmed_at) {
        await db.auth.signOut({scope:'local'})
        throw new Error(messages.email_not_verified)
      }
      // The server resolves their workspace. Plan links only open a request form.
      window.location.replace(interest === 'free' ? '/dashboard/workspace' : requestAccessHref(interest))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect. Try again.')
      setPending(false)
    }
  }
  return <main className="lp lp-entry">
    <div className="lp-entry-top"><PublicBrand /></div>
    <section aria-labelledby="entry-title">
      <h1 id="entry-title">{closed ? 'Explore a sample project' : start ? 'Start one project free' : 'Sign in to CPMreview'}</h1>
      {closed ? <>
        <p>New registrations are paused. You can still review a sample schedule, see milestone delays and check upcoming work without an account.</p>
        <a href="/sample" className="lp-btn">Open sample project <ArrowRight size={17}/></a>
      </> : <>
        <p className="lp-entry-intro">{start ? 'Save a baseline and your latest update. Verify your email to open your free dashboard.' :
          interest === 'free' ? 'Open your project or company workspace.' : 'Sign in to ask about ' + (interest === 'pro'?'Pro':'Company') + ' for your existing account.'}</p>
        <form method="post" onSubmit={submit}>
          {start && <>
            <label>Full name<input name="name" required autoComplete="name" maxLength={120} /></label>
            <label>Company <span className="lp-optional">(optional)</span><input name="company" autoComplete="organization" maxLength={160}/></label>
          </>}
          <label>Email address<input name="email" required type="email" autoComplete="email" /></label>
          <label>Password
            <span className="lp-password">
              <input name="password" required type={visible?'text':'password'} minLength={start ? 8 : undefined}
                autoComplete={start?'new-password':'current-password'} aria-describedby={start?'length':undefined}/>
              <button type="button" aria-label={visible?'Hide password':'Show password'} onClick={()=>setVisible(v=>!v)}>
                {visible?<EyeOff size={19}/>:<Eye size={19}/>}
              </button>
            </span>
          </label>
          {start ? <>
            <small id="length">Use at least 8 characters.</small>
            <label>Which plan interests you?
              <select name="plan" value={interest} onChange={e=>setInterest(signupPlan(e.target.value))} disabled={pending} aria-describedby="plan-note">
                <option value="free">Free · One project</option>
                <option value="pro">Pro · One project team</option>
                <option value="company">Company · Multiple projects</option>
              </select>
            </label>
            <small id="plan-note" aria-live="polite">{interest === 'free' ? 'No credit card required.' :
              'Your account starts on Free. We’ll record your interest in ' + (interest==='pro'?'Pro':'Company') + '. Paid features stay locked until activated separately.'}</small>
          </> : <a href="/auth/forgot-password">Forgot your password?</a>}
          {error && <p className="lp-entry-error" role="alert">{error}</p>}
          <button type="submit" disabled={pending} className="lp-btn">{pending?'Please wait…':start?'Create free account':'Sign in'} <ArrowRight size={17}/></button>
        </form>
      </>}
      <div className="lp-entry-switch">
        {start?<>Already registered? <a href={login}>Sign in</a></>:<>New to CPMreview? <a href={signupHref(interest)}>{ready?'Start free':'Check signup availability'}</a></>}
      </div>
    </section>
    {closed?<a className="lp-entry-sample" href={signupHref(interest)}>Check again for signup access</a>:
      <a className="lp-entry-sample" href="/sample">Explore sample project <ArrowRight size={16}/></a>}
  </main>
}
