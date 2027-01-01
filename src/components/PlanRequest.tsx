'use client'

import { useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { readPlanRecord, requestAccessHref, type PlanRecord } from '@/lib/launchPolicy'
import PublicBrand from './PublicBrand'
import './entry.css'

type PaidPlan = 'pro'|'company'
type Props = {
  userId:string
  account:string
  plan:PaidPlan
  initial:PlanRecord|null
  unavailable:boolean
}
const label={pro:'Pro',company:'Company'}
const formatDate=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'})

export default function PlanRequest({userId,account,plan,initial,unavailable}:Props) {
  const [selected,setSelected]=useState<PaidPlan>(plan)
  const [saved,setSaved]=useState(initial)
  const [company,setCompany]=useState(initial?.company||'')
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  const existing=saved && saved.plan!=='free' ? saved : null
  const unchanged=existing?.plan===selected && (!company.trim() || company.trim()===(existing?.company||''))
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || unchanged || unavailable) return
    setPending(true)
    setError('')
    try {
      const db=createClient()
      // Check for a sign-out or account switch in another tab before saving.
      const auth=await db.auth.getUser()
      if (auth.error || auth.data.user?.id!==userId || !auth.data.user?.email_confirmed_at) {
        setError('Your session changed. Sign in again before submitting.')
        return
      }
      const {data,error}=await db.rpc('cpmreview_request_plan',{p_plan:selected,p_company:company.trim()||null})
      const result=error ? null : readPlanRecord(data)
      if (!result || result.plan!==selected || !result.requested_at) throw new Error()
      setSaved(result)
      setCompany(result.company||'')
    } catch {
      setError('We could not confirm your request. Check again before retrying.')
    } finally {
      setPending(false)
    }
  }
  return <main className="lp lp-entry">
    <div className="lp-entry-top"><PublicBrand /></div>
    <section aria-labelledby="entry-title">
      <h1 id="entry-title">Plan interest</h1>
      {unavailable ? <>
        <p>We couldn’t load your plan details. Your existing access is unchanged.</p>
        <a className="lp-btn" href={requestAccessHref(selected)}>Check again</a>
      </> : <>
        <p className="lp-entry-intro">Let the CPMreview team know which plan interests you. Your access and billing stay the same.</p>
        {account&&<small className="lp-identity">Signed in as {account}</small>}
        <div role="status" aria-live="polite">
          {existing&&existing.plan!=='free'&&<p className="lp-entry-saved">
            {label[existing.plan]} interest saved{existing.requested_at?' · '+formatDate.format(new Date(existing.requested_at)):''}
          </p>}
        </div>
        <form method="post" onSubmit={submit}>
          <label>Which plan interests you?
            <select value={selected} disabled={pending} onChange={e=>{setSelected(e.target.value==='company'?'company':'pro');setError('')}}>
              <option value="pro">Pro · One project team</option>
              <option value="company">Company · Multiple projects</option>
            </select>
          </label>
          <label>Company <span className="lp-optional">(optional)</span>
            <input value={company} disabled={pending} onChange={e=>setCompany(e.target.value)} maxLength={160} autoComplete="organization" />
          </label>
          {saved?.company&&<small>Leave blank to keep your current company.</small>}
          {error&&<p className="lp-entry-error" role="alert">{error} <a href={requestAccessHref(selected)}>Check again</a></p>}
          <button className="lp-btn" type="submit" disabled={pending||unchanged||!!error}>
            {pending?'Saving…':unchanged?'Interest saved':existing?'Update interest':'Submit interest'}{!unchanged&&<ArrowRight size={17}/>}
          </button>
        </form>
      </>}
      <div className="lp-entry-switch"><a href="/dashboard/workspace">Back to dashboard</a></div>
    </section>
    <a className="lp-entry-sample" href="/#plans">Compare plans <ArrowRight size={16}/></a>
  </main>
}
