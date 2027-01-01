import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { readPlanRecord, signupHref, signupPlan } from '@/lib/launchPolicy'
import PlanRequest from '@/components/PlanRequest'
import '../landing.css'

export const metadata = { title:'Plan interest · CPMreview', robots:{index:false} }
export const dynamic = 'force-dynamic'

export default async function RequestAccess({searchParams}:{searchParams?:{plan?:string|string[]}}) {
  const selected=signupPlan(searchParams?.plan)
  const db=createClient()
  const auth=await db.auth.getUser().catch(()=>null)
  if (!auth) redirect('/access-unavailable')
  if (auth.error || !auth.data.user) {
    if (auth.error && auth.error.name!=='AuthSessionMissingError' && ![400,401,403].includes(auth.error.status||0)) {
      redirect('/access-unavailable')
    }
    redirect(signupHref(selected==='free'?'pro':selected))
  }
  const user=auth.data.user
  if (!user.email_confirmed_at) redirect('/login?error=email_not_verified&plan='+(selected==='company'?'company':'pro'))

  let saved
  try {
    const {data,error}=await db.rpc('cpmreview_my_plan')
    if (!error) saved=readPlanRecord(data)
  } catch { /* A missing plan service must not be presented as a new request. */ }
  const plan=selected==='free' ? (saved?.plan==='company'?'company':'pro') : selected
  return <PlanRequest userId={user.id} account={user.email||''} plan={plan} initial={saved??null} unavailable={saved===undefined}/>
}
