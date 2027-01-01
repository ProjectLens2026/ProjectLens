import { createClient } from './supabase/server'
import { checkAccess, registrationOpen, apiStatus, routeFor, type Access } from './starterAccess'
import { NextResponse } from 'next/server'
import { redirect } from 'next/navigation'

function enrollmentEnabled() {
  return process.env.CPMREVIEW_STARTER_ENABLED === 'true'
}
export async function signupReady() {
  if (!enrollmentEnabled()) return false
  try {
    const check = await createClient().rpc('cpmreview_starter_ready')
    return registrationOpen(true,check)
  } catch { return false }
}
async function access(): Promise<Access> {
  try {
    const db = createClient()
    const { data: { user }, error } = await db.auth.getUser()
    if (error && error.name !== 'AuthSessionMissingError') {
      if (error.status === 401 || error.status === 403 || error.status === 400) return 'guest'
      return 'unavailable'
    }
    return await checkAccess(user, enrollmentEnabled(),
      () => db.rpc('cpmreview_access'),
      () => db.from('organization_members').select('org_id').eq('user_id',user!.id).limit(1))
  } catch { return 'unavailable' }
}
export async function requireArea(area:'dashboard'|'free'|'start') {
  const target = routeFor(await access(),area)
  if (target) redirect(target)
}
export async function denyNonMember() {
  const status = apiStatus(await access())
  if (status === 200) return null
  const error = status === 401 ? 'Sign in first.' : status === 503 ? 'Access could not be verified.' : 'This feature requires workspace access.'
  return NextResponse.json({ error }, { status, headers:{ 'Cache-Control':'private, no-store' } })
}
