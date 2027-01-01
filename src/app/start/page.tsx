import { redirect } from 'next/navigation'
import { requireArea, signupReady } from '@/lib/starterServer'
import { createClient } from '@/lib/supabase/server'
import { requestAccessHref, signupPlan } from '@/lib/launchPolicy'
import EntryForm from '@/components/EntryForm'
import '../landing.css'
export const metadata = { title:'Start one project free · CPMreview' }
export const dynamic = 'force-dynamic'
export default async function Start({searchParams}:{searchParams?:{plan?:string|string[]}}) {
  const plan = signupPlan(searchParams?.plan)
  if (plan !== 'free') {
    // A confirmed user can register interest from their existing account.
    // This route never creates a request as a side effect of opening a link.
    let confirmed = false
    try {
      const {data,error} = await createClient().auth.getUser()
      confirmed = !error && !!data.user?.email_confirmed_at
    } catch { /* The access check below handles an unavailable session. */ }
    if (confirmed) redirect(requestAccessHref(plan))
  }
  await requireArea('start')
  return <EntryForm start ready={await signupReady()} plan={plan} />
}
