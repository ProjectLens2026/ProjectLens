'use client'

import { useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FREE_HREF } from '@/lib/launchPolicy'
import PublicBrand from './PublicBrand'
import './entry.css'

const messages:Record<string,string> = {
  email_not_verified: 'Confirm your email using the link in your inbox before signing in.',
  auth_callback_error: 'Your link is invalid or has expired. Request a new link or sign in.',
  auth_invalid_link: 'Your link is invalid or has expired. Request a new link or sign in.',
  session_expired: 'Your session expired. Please sign in again.',
}
export default function EntryForm({start=false, ready, reason}: {start?:boolean;ready:boolean;reason?:string}) {
  const [pending,setPending] = useState(false)
  const [visible,setVisible] = useState(false)
  const [error,setError] = useState(reason && Object.prototype.hasOwnProperty.call(messages,reason) ? messages[reason] : '')
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || (start && !ready)) return
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') || '').trim()
    const password = String(form.get('password') || '')
    const name = String(form.get('name') || '').trim()
    if (start && !name) return setError('Enter your name.')
    setPending(true)
    setError('')
    try {
      const db = createClient()
      if (start) {
        const result = await db.auth.signUp({email,password,options:{
          data:{name, account_type:'personal', role:'Project Manager', company:''},
          emailRedirectTo:window.location.origin + '/auth/callback',
        }})
        if (result.error) {
          const off = result.error.code==='signup_disabled' || /signups? (?:are )?not allowed/i.test(result.error.message)
          throw new Error(off ? 'Registration is unavailable. Contact sales@cpmreview.com for free access.' : result.error.message)
        }
        if (!result.data.session || !result.data.user?.email_confirmed_at) {
          window.location.assign('/auth/check-email?email='+encodeURIComponent(email))
          return
        }
      } else {
        const result = await db.auth.signInWithPassword({email,password})
        if (result.error) throw new Error(result.error.message)
        if (!result.data.user?.email_confirmed_at) {
          await db.auth.signOut()
          throw new Error(messages.email_not_verified)
        }
      }
      // A fresh server request resolves membership and avoids carrying cached
      // portfolio routes between two people sharing the same browser.
      window.location.replace('/dashboard/workspace')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect. Try again.')
      setPending(false)
    }
  }
  return <main className="lp lp-entry">
    <div className="lp-entry-top"><PublicBrand /></div>
    <section aria-labelledby="entry-title">
      <h1 id="entry-title">{start ? 'Start one project free' : 'Sign in to CPMreview'}</h1>
      <p className="lp-entry-intro">{start ? 'Track one baseline and your latest update. No credit card required.' : 'Open your project or company workspace.'}</p>
      {start && !ready ? <>
        <p>Free registration is currently by request. You can explore the sample project right away.</p>
        <a href={FREE_HREF} className="lp-btn">Request free access <ArrowRight size={17}/></a>
      </> : <form onSubmit={submit}>
        {start && <label>Full name<input name="name" required autoComplete="name" maxLength={120} /></label>}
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
        {start?<small id="length">Use at least 8 characters.</small>:<a href="/auth/forgot-password">Forgot your password?</a>}
        {error && <p className="lp-entry-error" role="alert">{error}</p>}
        <button type="submit" disabled={pending} className="lp-btn">{pending?'Please wait…':start?'Create free account':'Sign in'} <ArrowRight size={17}/></button>
      </form>}
      <div className="lp-entry-switch">
        {start?<>Already registered? <a href="/login">Sign in</a></>:<>New to CPMreview? <a href="/start">{ready?'Start free':'Request free access'}</a></>}
      </div>
    </section>
    <a className="lp-entry-sample" href="/sample">Explore sample project <ArrowRight size={16}/></a>
  </main>
}
